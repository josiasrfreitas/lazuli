import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { db } from "@lazuli/db";
import {
  ASSISTANT_EVERY_ROW,
  ASSISTANT_LARGEST_PAGE,
  ASSISTANT_PAGE_SIZE,
  ASSISTANT_REACHABLE_ROWS,
} from "@lazuli/validators";
import type { AnswerEvent, ResultWindow } from "../../src/assistant/answer.js";
import { labResponse } from "../../src/assistant/lab.js";
import {
  ADMIN,
  cleanStudentsListFixture,
  seedStudentsListFixture,
  NOW,
} from "../support/students-list-test-support.js";

before(async () => {
  await cleanStudentsListFixture();
  await seedStudentsListFixture();
});
after(cleanStudentsListFixture);
const session = { db, staffUser: ADMIN, now: NOW };
function post(body: object): Request {
  return new Request("http://localhost/api/laboratorio/assistente", {
    method: "POST",
    body: JSON.stringify(body),
  });
}
void it("delivers fixture counts through the three reads and a calculated chart and table", async () => {
  const response = await labResponse(
    session,
    post({ type: "answer", question: "Mostre as turmas por semestre." }),
  );
  const conversation = response.headers.get("x-conversation");
  assert.ok(conversation);
  const body = await response.text();
  const events = body
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as AnswerEvent);
  assert.deepEqual(
    events.map((event) => event.type),
    ["reading", "reading", "reading", "calculating", "text", "part", "part", "done"],
  );
  assert.deepEqual(
    events.flatMap((event) => (event.type === "reading" ? [event.subject] : [])),
    ["turmas", "alunos", "mensalidades e parcelas"],
  );
  const parts = events.flatMap((event) => (event.type === "part" ? [event.part] : []));
  assert.deepEqual(
    parts.map((piece) => piece.type),
    ["chart", "table"],
  );
  const table = parts.find((piece) => piece.type === "table");
  assert.ok(table);
  assert.equal(table.result, parts.find((piece) => piece.type === "chart")?.result);
  const request = {
    type: "read",
    conversation,
    result: table.result,
    columns: table.columns,
    offset: 0,
    limit: ASSISTANT_PAGE_SIZE,
  };
  const page = await labResponse(session, post(request));
  const window = (await page.json()) as ResultWindow;
  assert.ok(window.rows.some((row) => row.turmas === 2));
  assert.deepEqual(
    window.columns.map((column) => column.name),
    table.columns,
  );
  assert.equal(window.columns[0]?.label, "Semestre");
  // Screens opened before the page shrank, and tables that need every row at once.
  for (const limit of [ASSISTANT_LARGEST_PAGE, ASSISTANT_EVERY_ROW]) {
    const other = await labResponse(session, post({ ...request, limit }));
    assert.deepEqual(((await other.json()) as ResultWindow).rows, window.rows);
  }
  const refused = await labResponse(session, post({ ...request, limit: ASSISTANT_REACHABLE_ROWS }));
  assert.equal(refused.status, 400);
  await assert.rejects(
    labResponse(session, post({ ...request, conversation: crypto.randomUUID() })),
    /Sem acesso/,
  );
});
