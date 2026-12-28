import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { db } from "@lazuli/db";
import type { AnswerEvent } from "../../src/assistant/answer.js";
import { nameLists } from "../../src/assistant/names/load.js";
import { runLabTurn } from "../../src/assistant/lab-run.js";
import { createConversation, openConversation } from "../../src/assistant/session.js";
import { lists } from "../support/name-lists.js";
import {
  ADMIN,
  cleanStudentsListFixture,
  seedStudentsListFixture,
  NOW,
} from "../support/students-list-test-support.js";

before(async () => {
  nameLists.read = () => Promise.resolve(lists);
  await cleanStudentsListFixture();
  await seedStudentsListFixture();
});
after(cleanStudentsListFixture);
const session = { db, staffUser: ADMIN, now: NOW };
void it("runs a turn of the command-line laboratory over the three reads, with a calculated chart and table", async () => {
  const id = await createConversation(session);
  const events: AnswerEvent[] = [];
  await runLabTurn(session, {
    id,
    question: "Mostre as turmas por semestre.",
    history: { messages: [], archive: [] },
    signal: new AbortController().signal,
    events: (event) => {
      events.push(event);
      return Promise.resolve();
    },
  });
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
  assert.equal(table.result, parts[0]?.result);
  const page = { offset: 0, limit: 25 };
  const request = { conversation: id, result: table.result, columns: table.columns, ...page };
  const options = { signal: new AbortController().signal };
  const conversation = await openConversation(session, id, options);
  const window = await conversation.window(request);
  assert.ok(window.rows.some((row) => row.turmas === 2));
  assert.deepEqual(
    window.columns.map((column) => column.name),
    table.columns,
  );
  assert.equal(window.columns[0]?.label, "Semestre");
  await assert.rejects(openConversation(session, crypto.randomUUID(), options), /Sem acesso/);
});
