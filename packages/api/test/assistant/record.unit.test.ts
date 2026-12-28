import assert from "node:assert/strict";
import { test } from "node:test";
import { createChatLanguageModel } from "@lazuli/integrations/chat-model";
import { CalculationError } from "../../src/assistant/codes.js";
import { answerLog, logAnswer } from "../../src/assistant/diagnostics.js";
import { createAssistant } from "../../src/assistant/engine.js";
import {
  describePiece,
  describeRead,
  newRecord,
  SchemaReply,
  toolCode,
  type AnswerRecord,
} from "../../src/assistant/record.js";
import type { AnswerEvent } from "../../src/assistant/answer.js";
import type { Conversation, VisibleSource } from "../../src/assistant/session.js";
import { SourceError } from "../../src/assistant/sources/contract.js";
import { catalogStream, serializedBody } from "../support/catalog-provider.js";

const students: VisibleSource = {
  key: "lista_alunos",
  meaning: "Alunos.",
  example: "",
  date: { column: "data", basis: "snapshot", meaning: "Data." },
  columns: [{ name: "turma", type: "text", unit: "label", filter: "label" }],
};

void test("keeps only the names a list knows and the code of an error", () => {
  assert.deepEqual(
    describeRead([students], {
      nome: "lista_alunos",
      filtros: { de: "2026-01-01", turma: "TURMA_001", "Maria Prates": "x" },
    }),
    { tool: "read", list: "lista_alunos", filters: ["de", "turma", "unknown"] },
  );
  assert.equal(describeRead([students], { nome: "lista de Maria" }).list, "unknown");
  const inner = new CalculationError("calc_join_repeats_rows", "A junção repetiu linhas de Maria.");
  const outer = new Error("Corrija steps.", { cause: inner });
  assert.equal(
    toolCode(new SourceError(outer.message, toolCode(outer, "calc_refused")), "read_refused"),
    "calc_join_repeats_rows",
  );
  assert.equal(toolCode(new Error("Maria"), "calc_refused"), "calc_refused");
  assert.equal(toolCode(new Error("Maria")), undefined);
  assert.deepEqual(describePiece({ type: "chart", form: "Maria" }), {
    type: "chart",
    form: "unknown",
  });
  assert.deepEqual(describePiece({ type: "Maria" }), { type: "unknown" });
});

function call(name: "consultar" | "calcular", input: object): Promise<Response> {
  return catalogStream(true)
    .text()
    .then(
      (raw) =>
        new Response(
          raw
            .replaceAll('"consultar"', JSON.stringify(name))
            .replaceAll(
              JSON.stringify(JSON.stringify({ pedido: { key: "receita_anual", input: {} } })),
              JSON.stringify(JSON.stringify(input)),
            ),
          { headers: { "content-type": "text/event-stream" } },
        ),
    );
}
const secret = "Maria Prates";
const conversation: Conversation = {
  catalog: () => Promise.resolve([students]),
  discard: () => Promise.resolve(),
  read: () =>
    Promise.reject(new SourceError(`Filtro não aplicado: ${secret}.`, "read_unknown_filter")),
  keep: () => Promise.reject(new Error("unexpected keep")),
  result: () => Promise.reject(new SourceError("Resultado indisponível.")),
  window: () => Promise.reject(new Error("unexpected window")),
  mask: (text) => Promise.resolve(text.replace(secret, "PESSOA_NAO_LOCALIZADA_001")),
  deliver: (text) => Promise.resolve({ text, unknown: [] }),
};

void test("records what an answer did without a word of it", async () => {
  const layout = { extra: [], split: null, width: "full", style: null };
  const chart = { type: "chart", form: "bar", ...layout, result: "r9" };
  const steps = [
    call("consultar", { nome: "lista_alunos", filtros: { de: "2026-01-01", [secret]: "x" } }),
    call("calcular", { ids: ["r9"], motor: "sql", sql: `SELECT '${secret}' AS nome FROM r9` }),
    Promise.resolve(
      catalogStream(false, {
        answer: JSON.stringify({
          parts: [{ ...chart, title: secret, ["x"]: "nome", ["y"]: "valor_reais" }],
        }),
      }),
    ),
    Promise.resolve(
      catalogStream(false, {
        answer: JSON.stringify({ parts: [{ type: "text", text: `Não achei ${secret}.` }] }),
      }),
    ),
  ];
  const bodies: string[] = [];
  const model = createChatLanguageModel("gpt-6.1-terra", {
    source: { OPENAI_API_KEY: "fake" },
    shareTraffic: false,
    fetch: (_url, init) => {
      bodies.push(serializedBody(init?.body));
      return steps[bodies.length - 1]!;
    },
  });
  assert.ok(model);
  const record = newRecord();
  await createAssistant(model, { record })(
    { role: "ADMIN", now: new Date(), semester: "2026.2" },
    { question: `quanto ${secret} deve?`, conversation, history: { messages: [], archive: [] } },
    () => Promise.resolve(),
    new AbortController().signal,
  );
  const { tools, pieces, ...rest } = record;
  assert.deepEqual(
    tools.map((call) => ({ ...call, duration_ms: 0 })),
    [
      {
        tool: "read",
        list: "lista_alunos",
        filters: ["de", "unknown"],
        outcome: "refused",
        code: "read_unknown_filter",
        duration_ms: 0,
      },
      {
        tool: "calculate",
        engine: "sql",
        outcome: "refused",
        code: "calc_unknown_result",
        duration_ms: 0,
      },
    ],
  );
  assert.deepEqual(pieces, [
    { attempt: 1, type: "chart", form: "bar", outcome: "refused", code: "piece_unknown_result" },
    { attempt: 2, type: "text", outcome: "accepted" },
  ]);
  assert.deepEqual(rest, { steps: 4, repair: "refused_piece", delivered: 2, fallback: false });
  const logged = JSON.stringify(record);
  for (const word of ["Maria", "Prates", "PESSOA", "SELECT", "r9", "2026", "valor_reais", "nome"])
    assert.ok(!logged.includes(word), word);
});

type Script = Promise<Response>[];
const said = (text: string): Promise<Response> =>
  Promise.resolve(
    catalogStream(false, { answer: JSON.stringify({ parts: [{ type: "text", text }] }) }),
  );
async function run(
  script: () => Script,
  { record, talk = conversation }: { record?: AnswerRecord; talk?: Conversation },
): Promise<AnswerEvent[]> {
  const steps = script();
  let sent = 0;
  const model = createChatLanguageModel("gpt-6.1-terra", {
    source: { OPENAI_API_KEY: "fake" },
    shareTraffic: false,
    fetch: () => steps[sent++]!,
  });
  assert.ok(model);
  const events: AnswerEvent[] = [];
  await createAssistant(model, record ? { record } : {})(
    { role: "ADMIN", now: new Date(), semester: "2026.2" },
    { question: "Quantos?", conversation: talk, history: { messages: [], archive: [] } },
    (event) => {
      events.push(event);
      return Promise.resolve();
    },
    new AbortController().signal,
  );
  return events;
}

const readThenSay = (): Script => [
  call("consultar", { nome: "lista_alunos", filtros: {} }),
  said("Pronto."),
];
void test("answers the same when every write to the record fails", async () => {
  const broken = new Proxy(newRecord(), {
    get: () => {
      throw new Error("record");
    },
    set: () => {
      throw new Error("record");
    },
  });
  assert.deepEqual(await run(readThenSay, { record: broken }), await run(readThenSay, {}));
  const plain = await run(readThenSay, {});
  assert.deepEqual(
    plain.map(({ type }) => type),
    ["reading", "text", "done"],
  );
});

void test("records a schema of a known list, and a refusal for an unknown one", async () => {
  const record = newRecord();
  const talk = { ...conversation, read: () => Promise.reject(new SchemaReply("Colunas.")) };
  await run(
    () => [
      call("consultar", { nome: "lista_de_ninguem", esquema: true }),
      call("consultar", { nome: "lista_alunos", esquema: true }),
      said("Pronto."),
    ],
    { record, talk },
  );
  assert.deepEqual(
    record.tools.map(({ list, outcome, code }) => ({ list, outcome, code })),
    [
      { list: "unknown", outcome: "refused", code: "read_unknown_list" },
      { list: "lista_alunos", outcome: "schema", code: undefined },
    ],
  );
});

const empty = (): Promise<Response> =>
  Promise.resolve(catalogStream(false, { answer: JSON.stringify({ parts: [{ type: "nada" }] }) }));
void test("keeps the refused pieces of an answer that ends without any", async () => {
  const record = newRecord();
  const events = await run(() => [empty(), empty()], { record });
  assert.equal(events.at(-1)?.type, "failed");
  assert.deepEqual(record.pieces[0], {
    attempt: 1,
    type: "unknown",
    outcome: "refused",
    code: "piece_format",
  });
});

void test("writes the log only after the answer has finished its own work", async (context) => {
  const order: string[] = [];
  context.mock.method(answerLog, "write", () => order.push("log"));
  logAnswer({
    answer_id: "a",
    model: "m",
    effort: "medium",
    outcome: "delivered",
    duration_ms: 1,
    ...newRecord(),
  });
  for (let step = 0; step < 50; step += 1) await Promise.resolve();
  order.push("done");
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(order, ["done", "log"]);
});
