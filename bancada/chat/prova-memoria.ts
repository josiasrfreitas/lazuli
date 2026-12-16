// Run with --experimental-test-module-mocks on the synthetic fixture. No network or reservations.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mock } from "node:test";
let allowed = true;
let checks = 0;

mock.module("./fixture.js", {
  namedExports: { fixture: async () => {}, shutdown: async () => {} },
});
mock.module("./gate.js", {
  namedExports: {
    gate: async () => ({
      db: { $transaction: (read: any) => read({ $executeRaw: () => {} }) },
      auth: () => {
        checks++;
        if (!allowed) throw Error("Acesso encerrado.");
      },
      staffUser: { role: "ADMIN" },
      question: async (q: string) => q,
      unmask: (x: string) => x,
    }),
    Feedback: Error,
  },
});
mock.module("./prompt.js", { namedExports: { prompt: () => "Escola fictícia" } });
mock.module("./consultar.js", {
  namedExports: {
    consultar: () => ({
      name: "turmas",
      rows: [],
      columns: [],
      filters: {},
      total: 0,
      cut: false,
      meaning: "Turma",
    }),
  },
});
mock.module("./indicadores.js", { namedExports: { indicadores: () => {} } });
mock.module("./falha.js", {
  namedExports: {
    failTurn: (e: Error) => {
      throw e;
    },
  },
});
mock.module("./cost.js", {
  namedExports: { SpendingLimit: class extends Error {}, reserve: () => () => {} },
});
process.env.OPENAI_API_KEY = "offline";
let reuse = false;
let schemaOnly = false;
const bodies: string[] = [];
globalThis.fetch = async (_, init) => {
  bodies.push(String(init?.body));
  const item = {
    type: "function_call",
    status: "completed",
    id: "fc_1",
    call_id: "call_1",
    name: "consultar",
    arguments: JSON.stringify({
      nome: reuse && bodies.length === 3 ? "r1" : "turmas",
      ...(schemaOnly && bodies.length === 3 ? { esquema: true } : {}),
    }),
  };
  const events =
    bodies.length === 1 || (reuse && bodies.length === 3)
      ? [
          { type: "response.output_item.added", output_index: 0, item: { ...item, arguments: "" } },
          { type: "response.output_item.done", output_index: 0, item },
        ]
      : [
          {
            type: "response.output_item.added",
            output_index: 0,
            item: {
              type: "message",
              status: "completed",
              id: "msg_1",
              role: "assistant",
              content: [],
            },
          },
          {
            type: "response.output_text.delta",
            item_id: "msg_1",
            output_index: 0,
            content_index: 0,
            delta: "Nenhuma.",
          },
          {
            type: "response.output_item.done",
            output_index: 0,
            item: {
              type: "message",
              status: "completed",
              id: "msg_1",
              role: "assistant",
              content: [],
            },
          },
        ];
  return new Response(
    [
      ...events,
      {
        type: "response.completed",
        response: { usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } },
      },
    ]
      .map((e) => "data: " + JSON.stringify(e) + "\n\n")
      .join(""),
    { headers: { "Content-Type": "text/event-stream" } },
  );
};
const { conversar, shutdown } = await import("./index.js");
try {
  // Raw fetch bodies recorded on 3706e3d28 with these same responses.
  const questions = ["Quantas turmas ativas?", "E à tarde?"];
  for (const options of [{}, { groupMemory: false }]) {
    bodies.length = 0;
    await conversar(questions, options);
    assert.equal(bodies.length, 3);
    assert.equal(
      createHash("sha256").update(JSON.stringify(bodies)).digest("hex"),
      "a5e9f416f3cad8b319bd117636eb7435cc1a55d7b2cb008883698526847e7196",
    );
  }
  reuse = true;
  for (allowed of [true, false]) {
    bodies.length = 0;
    const turns = await conversar([...questions, "E amanhã?"], { groupMemory: true });
    assert.match(bodies[2]!, /r1 · Turma · 0 linhas/);
    assert.equal(bodies.at(-1)?.match(/Grupos anteriores/g)?.length, 1);
    const call = turns[1]!.calls[0]!;
    if (allowed) {
      assert.equal(call.id, "r1");
      assert.equal(call.total, 0);
      assert.equal(bodies[3]!.match(/leituras_brasilia/g)?.length, 2);
    } else assert.equal(call.error, "Acesso encerrado.");
  }
  allowed = true;
  schemaOnly = true;
  bodies.length = 0;
  const schemaTurns = await conversar(questions, { groupMemory: true });
  assert.equal(schemaTurns[1]?.calls[0]?.total, 0);
  assert.equal(bodies[3]!.match(/leituras_brasilia/g)?.length, 2);
  assert.equal(checks, 3);
} finally {
  await shutdown();
}
