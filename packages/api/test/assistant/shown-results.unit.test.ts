import assert from "node:assert/strict";
import { it } from "node:test";
import type { Result } from "../../src/assistant/result.js";
import type { Conversation, VisibleSource } from "../../src/assistant/session.js";
import { tools } from "../../src/assistant/tools.js";

const source: Pick<VisibleSource, "key" | "columns"> = {
  key: "lista_aulas",
  columns: [],
};
const list: Result = {
  name: "lista_aulas",
  filters: {},
  cut: false,
  total: 30,
  columns: [{ name: "nota", type: "text" }],
  rows: Array.from({ length: 30 }, () => ({ nota: "x".repeat(300) })),
};
void it("shows whole small lists until the answer has seen enough, then a sample of each", async () => {
  let count = 0;
  const conversation: Pick<Conversation, "read"> = {
    read: () => {
      count += 1;
      return Promise.resolve({ id: `r${count}`, result: list });
    },
  };
  const { consultar } = tools(conversation as Conversation, {
    events: () => Promise.resolve(),
    signal: new AbortController().signal,
    abort: new AbortController(),
    calls: new Map(),
    results: new Map(),
    catalog: [source as VisibleSource],
    previous: new Set(),
    record: () => {},
  });
  const replies = [];
  for (let call = 0; call < 14; call += 1) {
    const reply = (await consultar!.execute!(
      { nome: "lista_aulas" },
      { toolCallId: String(call), messages: [], context: {} },
    )) as object;
    replies.push(reply);
  }
  assert.ok("linhas" in replies[0]!);
  const last = replies.at(-1)!;
  assert.equal("linhas" in last, false);
  assert.deepEqual(Reflect.get(last, "tabela_paginada"), { result: "r14", linhas: 30 });
  // Together they leave room for the instructions and the conversation in one request.
  assert.ok(JSON.stringify(replies).length < 100_000);
});
