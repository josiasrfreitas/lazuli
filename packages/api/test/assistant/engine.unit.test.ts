import { EngineError } from "../../src/assistant/engine-error.js";
import { failureDetails } from "../../src/assistant/diagnostics.js";
import { Aliases, createAliasBook } from "../../src/assistant/aliases.js";
import { SourceError } from "../../src/assistant/sources/contract.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { scriptedChatModel, textStep } from "../support/chat-test-support.js";
import { createAssistant } from "../../src/assistant/engine.js";
import type { AnswerEvent } from "../../src/assistant/answer.js";
import type { Conversation } from "../../src/assistant/session.js";
import { createChatLanguageModel } from "@lazuli/integrations/chat-model";
import { catalogStream, serializedBody } from "../support/catalog-provider.js";
import { compact, type History } from "../../src/assistant/history.js";

const unavailable = (): Promise<never> => Promise.reject(new Error("unexpected read"));
const conversation: Conversation = {
  catalog: () => Promise.resolve([]),
  discard: () => Promise.resolve(),
  read: unavailable,
  keep: unavailable,
  result: () => Promise.reject(new SourceError("Missing result")),
  window: unavailable,
  mask: (text) => Promise.resolve(text),
  deliver: (text) => Promise.resolve({ text, unknown: [] }),
};
void test("answers with checked text through an injected provider", async () => {
  const parts = [{ type: "text", text: "Olá!" }];
  const answer = createAssistant(
    scriptedChatModel([textStep(JSON.stringify({ parts }), { input: 10, output: 10 })]),
  );
  const events: AnswerEvent[] = [];
  const result = await answer(
    { role: "ADMIN", now: new Date(), semester: "2026.2" },
    { question: "Oi", conversation, history: { messages: [], archive: [] } },
    (event) => {
      events.push(event);
      return Promise.resolve();
    },
    new AbortController().signal,
  );
  assert.deepEqual(result, parts);
  assert.deepEqual(events, [{ type: "text", position: 0, delta: "Olá!" }, { type: "done" }]);
});

const actor = { role: "ADMIN", now: new Date(), semester: "2026.2" };
const text = { type: "text", text: "Confira as turmas." };
const invalid = {
  type: "table",
  width: "full",
  style: null,
  result: "r99",
  columns: ["turma"],
  title: "Turmas",
};
function replay(send: typeof fetch, failures: object[] = []): ReturnType<typeof createAssistant> {
  const model = createChatLanguageModel("gpt-6.1-terra", {
    source: { OPENAI_API_KEY: "fake" },
    shareTraffic: false,
    fetch: send,
  });
  assert.ok(model);
  return createAssistant(model, {
    failure: (issue) => {
      failures.push(issue);
    },
  });
}
function capture(events: AnswerEvent[]): (event: AnswerEvent) => Promise<void> {
  return (event) => {
    events.push(event);
    return Promise.resolve();
  };
}
void test("keeps text, omits foreign tables and only sends the masked question", async () => {
  const events: AnswerEvent[] = [];
  const bodies: string[] = [];
  const answer = replay((_url, init) => {
    bodies.push(serializedBody(init?.body));
    return Promise.resolve(
      catalogStream(false, { answer: JSON.stringify({ parts: [invalid, text] }) }),
    );
  });
  const history: History = { messages: [], archive: [] };
  const aliases = new Aliases(
    createAliasBook(),
    new Map([["first", { name: "Maria Beatriz Fagundes", kind: "ALUNO" }]]),
  );
  const turn = {
    conversation: { ...conversation, mask: (raw: string) => Promise.resolve(aliases.mask(raw)) },
    question: "Quanto Beatriz Fagundes deve?",
    history,
  };
  for (const question of [turn.question, "e agora?"])
    await answer(actor, { ...turn, question }, capture(events), new AbortController().signal);
  assert.equal(bodies.length, 4);
  assert.match(bodies[1]!, /tabela.*resultado r99 inexistente/iu);
  assert.equal(history.archive.length, 2);
  assert.equal(history.archive[0]?.answer, JSON.stringify({ parts: [null, text] }));
  assert.doesNotMatch(bodies[2]!, /r99|\[null,/u);
  assert.doesNotMatch(JSON.stringify(history), /Beatriz|Fagundes/iu);
  for (const body of bodies) {
    assert.doesNotMatch(body, /Beatriz|Fagundes/iu);
    assert.match(body, /ALUNO_001/);
    assert.match(body, /"store":false/);
    assert.match(body, /"strict":true/);
    assert.doesNotMatch(body, /"name":"indicadores"/u);
    assert.match(body, /1 a 4 indicadores, use numbers/u);
  }
  assert.deepEqual(events.slice(0, 3), [
    { type: "omitted", position: 0 },
    { type: "text", position: 1, delta: text.text },
    { type: "done" },
  ]);
});
void test("shares one tool-free rewrite between an unknown alias and an invalid chart", async () => {
  const choices: string[] = [];
  const answer = replay((_url, init) => {
    const body = serializedBody(init?.body);
    choices.push((JSON.parse(body) as { tool_choice: string }).tool_choice);
    if (choices.length === 2) assert.match(body, /gráfico.*resultado r99 inexistente/iu);
    const chart = {
      type: "chart",
      width: "full",
      style: null,
      form: "bar",
      extra: [],
      split: null,
      result: "r99",
      title: "Turmas",
      ["x"]: "turma",
      ["y"]: "vagas",
    };
    return Promise.resolve(
      catalogStream(false, { answer: JSON.stringify({ parts: [text, chart] }) }),
    );
  });
  const events: AnswerEvent[] = [];
  const blocked = {
    ...conversation,
    deliver: () => Promise.resolve({ text: "", unknown: ["ALUNO_999"] }),
  };
  await answer(
    actor,
    { conversation: blocked, question: "Quem?", history: { messages: [], archive: [] } },
    capture(events),
    new AbortController().signal,
  );
  assert.deepEqual(choices, ["auto", "none"]);
  assert.deepEqual(events, [{ type: "failed", reason: "failed" }]);
});
void test("honors Retry-After without retry or history, and stops before a cancelled request", async () => {
  let attempts = 0;
  const answer = replay(() => {
    attempts++;
    return Promise.resolve(new Response("busy", { status: 429, headers: { "retry-after": "17" } }));
  });
  const history: History = { messages: [], archive: [] };
  const events: AnswerEvent[] = [];
  const turn = { conversation, history, question: "Quantas?" };
  await answer(actor, turn, capture(events), new AbortController().signal);
  await answer(actor, turn, capture(events), AbortSignal.abort());
  assert.equal(attempts, 1);
  assert.deepEqual(events, [{ type: "failed", reason: "busy", retryAfterSeconds: 17 }]);
  assert.deepEqual(history, { messages: [], archive: [] });
});
void test("reserves step eleven for a tool-free rewrite", async () => {
  const choices: string[] = [];
  const calls = 9;
  const answer = replay((_url, init) => {
    choices.push((JSON.parse(serializedBody(init?.body)) as { tool_choice: string }).tool_choice);
    return Promise.resolve(
      catalogStream(choices.length <= calls, { answer: JSON.stringify({ parts: [text] }) }),
    );
  });
  const events: AnswerEvent[] = [];
  await answer(
    actor,
    { conversation, question: "Quantas?", history: { messages: [], archive: [] } },
    capture(events),
    new AbortController().signal,
  );
  assert.deepEqual(choices, [...Array.from({ length: calls }, () => "auto"), "none"]);
  assert.deepEqual(events.at(-1), { type: "done" });
});
void test("does not treat an interrupted model request as missing school data", async () => {
  const answer = replay(() => Promise.reject(new TypeError("fetch failed")));
  const events: AnswerEvent[] = [];
  await answer(
    actor,
    { conversation, question: "Quem?", history: { messages: [], archive: [] } },
    capture(events),
    new AbortController().signal,
  );
  assert.deepEqual(events, [{ type: "failed", reason: "connection" }]);
});
async function calculationCall(input: object): Promise<Response> {
  const raw = await catalogStream(true).text();
  return new Response(
    raw
      .replaceAll("consultar", "calcular")
      .replaceAll(
        JSON.stringify(JSON.stringify({ pedido: { key: "receita_anual", input: {} } })),
        JSON.stringify(JSON.stringify(input)),
      ),
    { headers: { "content-type": "text/event-stream" } },
  );
}
async function calculationFeedback(
  input: object,
  turn: { conversation: Conversation; history: History },
): Promise<string> {
  const bodies: string[] = [];
  const answer = replay((_url, init) => {
    bodies.push(serializedBody(init?.body));
    if (bodies.length > 1)
      return Promise.resolve(catalogStream(false, { answer: JSON.stringify({ parts: [text] }) }));
    return calculationCall(input);
  });
  await answer(actor, { ...turn, question: "Quantas?" }, capture([]), new AbortController().signal);
  assert.equal(bodies.length, 2);
  return bodies[1]!;
}
void test("keeps untyped calculation exceptions out of the next provider request", async () => {
  const feedback = await calculationFeedback(
    { ids: ["r1"], motor: "steps", steps: "[]" },
    { conversation, history: { messages: [], archive: [] } },
  );
  assert.match(feedback, /Não consegui concluir o cálculo/);
});
void test("tells the provider which id was omitted without echoing the rows", async () => {
  const ids = ["r2", "r1"];
  const steps = JSON.stringify([{ op: "group", by: [], metrics: { total: "count" } }]);
  const archive = [{ ids, question: "oi", answer: "oi", calls: new Map(), table: undefined }];
  const row = { hidden: "private-value" };
  const result: Conversation["result"] = () =>
    Promise.resolve({
      name: "lista_alunos",
      columns: [],
      rows: [row],
      total: 1,
      cut: false,
      filters: {},
    });
  const feedback = await calculationFeedback(
    { ids, motor: "steps", steps },
    { conversation: { ...conversation, result }, history: { messages: [], archive } },
  );
  assert.match(feedback, /r1.*uma chamada por resultado.*UNION ALL/u);
  assert.doesNotMatch(feedback, /private-value/u);
});
void test("returns actionable SQL column errors without exposing cells or saved filters", async () => {
  const ids = ["r1"];
  const archive = [{ ids, question: "oi", answer: "oi", calls: new Map(), table: undefined }];
  const row = { aluno: "private-cell" };
  const result: Conversation["result"] = () =>
    Promise.resolve({
      name: "lista_alunos",
      columns: [{ name: "aluno", type: "text" }],
      rows: [row],
      total: 1,
      cut: false,
      filters: { aluno: "private-filter" },
    });
  const feedback = await calculationFeedback(
    { ids, motor: "sql", sql: "SELECT ausente FROM r1" },
    { conversation: { ...conversation, result }, history: { messages: [], archive } },
  );
  assert.doesNotMatch(feedback, /private-cell/u);
  // History includes the saved filters. The diagnostic itself needs only the schema.
  const body = JSON.parse(feedback) as { input: { type?: string; output?: string }[] };
  const diagnostic = body.input.find((item) => item.type === "function_call_output")?.output ?? "";
  assert.match(diagnostic, /Coluna inexistente.*ausente.*r1\(aluno\)/u);
  assert.doesNotMatch(diagnostic, /private-filter/u);
});
void test("does not reload the entire archive before each question", async () => {
  const reads: string[] = [];
  const archive = Array.from({ length: 20 }, (_value, index) => ({
    ids: ["r" + (index + 1)],
    question: "oi",
    answer: "oi",
    calls: new Map(),
    table: undefined,
  }));
  const answer = replay(() =>
    Promise.resolve(catalogStream(false, { answer: JSON.stringify({ parts: [text] }) })),
  );
  await answer(
    actor,
    {
      conversation: {
        ...conversation,
        result: (id) => {
          reads.push(id);
          return Promise.resolve({
            name: "lista_turmas",
            columns: [],
            rows: [],
            filters: {},
            total: 0,
            cut: false,
          });
        },
      },
      question: "Quantas?",
      history: { messages: [], archive },
    },
    capture([]),
    new AbortController().signal,
  );
  assert.deepEqual(reads, ["r17", "r18", "r19", "r20"]);
});
void test("opens the conversation with the engine signal and cancels it after a failure", async () => {
  let opened: AbortSignal | undefined;
  const answer = replay(() => Promise.reject(new TypeError("fetch failed")));
  const open = (signal: AbortSignal): Promise<Conversation> => {
    opened = signal;
    return Promise.resolve(conversation);
  };
  await answer(
    actor,
    { conversation: open, question: "Quantas?", history: { messages: [], archive: [] } },
    capture([]),
    new AbortController().signal,
  );
  assert.equal(opened?.aborted, true);
});
void test("omits refused positions from compressed history without discarding them from replay", () => {
  const entry = {
    ids: [],
    table: undefined,
    question: "Turmas?",
    calls: new Map(),
    answer: JSON.stringify({ parts: [null, text] }),
  };
  const messages: History["messages"] = [{ role: "user", content: "A".repeat(33000) }];
  compact(messages, { archive: [entry, entry, entry], results: new Map() });
  assert.equal(messages[1]?.content, JSON.stringify({ parts: [text] }));
  assert.equal(entry.answer, JSON.stringify({ parts: [null, text] }));
});

for (const [columns, reason] of [
  [["turma", "horario"], /tabela.*horario.*turma, vagas/iu],
  [Array.from({ length: 9 }, (_value, index) => String(index)), /tabela.*oito colunas/iu],
] as const) {
  void test(
    "repairs the invalid table once before emitting any pieces: " + columns.length,
    async () => {
      const bodies: string[] = [];
      const table = { ...invalid, result: "r2" };
      const answer = replay((_url, init) => {
        bodies.push(serializedBody(init?.body));
        const parts = [text, bodies.length === 1 ? { ...table, columns } : table];
        return Promise.resolve(catalogStream(false, { answer: JSON.stringify({ parts }) }));
      });
      const events: AnswerEvent[] = [];
      const history: History = { messages: [], archive: [] };
      const local: Conversation = {
        ...conversation,
        result: () =>
          Promise.resolve({
            name: "lista_turmas",
            columns: [
              { name: "turma", type: "text" },
              { name: "vagas", type: "number" },
            ],
            rows: [{ turma: "TURMA_001", vagas: 2 }],
            total: 1,
            cut: false,
            filters: {},
          }),
      };
      const result = await answer(
        actor,
        { conversation: local, question: "Quais?", history },
        capture(events),
        new AbortController().signal,
      );
      assert.equal(bodies.length, 2);
      assert.match(bodies[1]!, /"tool_choice":"none"/u);
      assert.match(bodies[1]!, reason);
      assert.deepEqual(result, [text, table]);
      assert.deepEqual(
        events.map((event) => event.type),
        ["text", "part", "done"],
      );
      assert.doesNotMatch(JSON.stringify(history), /horario|Reescreva/u);
    },
  );
}

const repairCases = [
  "provider",
  "unexpected tool",
  "missing text",
  "unknown",
  "worse",
  "cancel",
  "deadline",
] as const;
type RepairCase = (typeof repairCases)[number];

function repairReply(reason: RepairCase, stop: AbortController): Response {
  if (reason === "provider") throw new TypeError("fetch failed");
  if (reason === "unexpected tool") return catalogStream(true);
  if (reason === "cancel" || reason === "deadline") stop.abort();
  const replacement = { type: "text", text: "ALUNO_999" };
  if (reason === "missing text")
    return catalogStream(false, { answer: JSON.stringify({ parts: [] }) });
  const parts = reason === "worse" ? [text, invalid, invalid] : [replacement];
  return catalogStream(false, { answer: JSON.stringify({ parts }) });
}

for (const reason of repairCases) {
  void test(
    "handles failed table repair without storing the rejected reply: " + reason,
    async (context) => {
      const stop = new AbortController();
      if (reason === "deadline") context.mock.method(AbortSignal, "timeout", () => stop.signal);
      const failures: object[] = [];
      let requests = 0;
      const answer = replay(() => {
        requests++;
        if (requests === 1)
          return Promise.resolve(
            catalogStream(false, { answer: JSON.stringify({ parts: [text, invalid] }) }),
          );
        return Promise.resolve(repairReply(reason, stop));
      }, failures);
      const history: History = { messages: [], archive: [] };
      const events: AnswerEvent[] = [];
      const local: Conversation = {
        ...conversation,
        deliver: (value) =>
          Promise.resolve(
            value === "ALUNO_999" ? { text: "", unknown: [value] } : { text: value, unknown: [] },
          ),
      };
      const result = await answer(
        actor,
        { conversation: local, question: "Quais?", history },
        capture(events),
        reason === "cancel" ? stop.signal : new AbortController().signal,
      );
      assert.equal(requests, 2);
      if (reason === "unknown") assert.match(JSON.stringify(failures), /unknown_reference/u);
      if (reason === "missing text") assert.match(JSON.stringify(failures), /empty_answer/u);
      if (reason === "cancel" || reason === "deadline") {
        assert.deepEqual(result, []);
        assert.deepEqual(history, { messages: [], archive: [] });
        assert.deepEqual(events, reason === "cancel" ? [] : [{ type: "failed", reason: "failed" }]);
        return;
      }
      assert.deepEqual(result, [text]);
      assert.deepEqual(events, [
        { type: "text", position: 0, delta: text.text },
        { type: "omitted", position: 1 },
        { type: "done" },
      ]);
      assert.equal(history.archive[0]?.answer, JSON.stringify({ parts: [text, null] }));
      assert.match(JSON.stringify(history.messages), /Confira as turmas/u);
      assert.doesNotMatch(JSON.stringify(history), /ALUNO_999|Reescreva|r99/u);
    },
  );
}

void test("keeps the first text if a repair drops the requested visual", async () => {
  const bodies: string[] = [];
  const answer = replay((_url, init) => {
    bodies.push(serializedBody(init?.body));
    const parts =
      bodies.length === 1 ? [text, invalid] : [{ type: "text", text: "Corrigindo o resultado." }];
    return Promise.resolve(catalogStream(false, { answer: JSON.stringify({ parts }) }));
  });
  const history: History = { messages: [], archive: [] };
  const result = await answer(
    actor,
    { conversation, history, question: "Quais?" },
    capture([]),
    new AbortController().signal,
  );
  assert.deepEqual(result, [text]);
  assert.match(
    bodies[1]!,
    /resposta completa.*mesma pergunta.*sem mencionar.*tentativa.*correção/iu,
  );
  assert.doesNotMatch(JSON.stringify(history), /Corrigindo/u);
});

void test("reports only safe failure fields and the actual provider step", async () => {
  const failures: object[] = [];
  let calls = 0;
  const answer = replay(() => {
    calls++;
    if (calls === 1) return Promise.resolve(catalogStream(true));
    return Promise.resolve(new Response("private response", { status: 503 }));
  }, failures);
  await answer(
    actor,
    { conversation, history: { messages: [], archive: [] }, question: "private question" },
    capture([]),
    new AbortController().signal,
  );
  const [issue] = failures;
  assert.ok(
    issue && "durationMs" in issue && typeof issue.durationMs === "number" && issue.durationMs >= 0,
  );
  assert.deepEqual(failures, [
    { errorClass: "APICallError", status: 503, step: 2, durationMs: issue.durationMs },
  ]);
});

void test("records only allowlisted nested connection codes", async () => {
  const failures: object[] = [];
  const cause = Object.assign(new Error("private rows"), {
    code: "ECONNRESET",
    name: "private name",
  });
  const answer = replay(() => Promise.reject(new TypeError("fetch failed", { cause })), failures);
  await answer(
    actor,
    { conversation, history: { messages: [], archive: [] }, question: "private question" },
    capture([]),
    new AbortController().signal,
  );
  assert.equal(failures.length, 1);
  assert.match(JSON.stringify(failures), /ECONNRESET/u);
  assert.doesNotMatch(JSON.stringify(failures), /private|fetch failed/u);
});

const stageResult: Conversation["result"] = (id) =>
  Promise.resolve({
    name: id === "r1" ? "lista_alunos" : "lista_turmas",
    columns: [
      { name: "turma", type: "text" },
      { name: "estagio", type: "text" },
    ],
    rows: [{ turma: "T", estagio: id === "r1" ? "private-left" : "private-right" }],
    total: 1,
    cut: false,
    filters: {},
  });

void test("explains which joined column to use without exposing the conflicting values", async () => {
  const ids = ["r1", "r2"];
  const archive = [{ ids, question: "Turmas?", answer: "Ok", calls: new Map(), table: undefined }];
  const steps = JSON.stringify([
    { op: "join", right: "r2", by: ["turma"] },
    { op: "group", by: ["estagio"], metrics: { classes: "distinct:turma" } },
  ]);
  const feedback = await calculationFeedback(
    { ids, motor: "steps", steps },
    { conversation: { ...conversation, result: stageResult }, history: { messages: [], archive } },
  );
  assert.match(feedback, /estagio tem valores diferentes.*r2_estagio.*SQL/u);
  assert.doesNotMatch(feedback, /private-left|private-right/u);
});

void test("changes only the chart form on agora em pizza in the same conversation", async () => {
  const history: History = { archive: [], messages: [] };
  const events: AnswerEvent[] = [];
  const bodies: string[] = [];
  const answer = replay((_url, init) => {
    bodies.push(serializedBody(init?.body));
    const chart = {
      type: "chart",
      width: "full",
      style: null,
      result: "r1",
      title: "Vagas",
      ["x"]: "turma",
      ["y"]: "vagas",
      extra: [],
      split: null,
      form: bodies.length === 1 ? "ring" : "pie",
    };
    return Promise.resolve(
      catalogStream(false, { answer: JSON.stringify({ parts: [text, chart] }) }),
    );
  });
  const shared: Conversation = {
    ...conversation,
    result: (id) => {
      assert.equal(id, "r1");
      return Promise.resolve({
        name: "lista_turmas",
        rows: [
          { turma: "A", vagas: 1 },
          { turma: "B", vagas: 2 },
        ],
        columns: [
          { name: "turma", type: "text" },
          { name: "vagas", type: "number" },
        ],
        measures: { vagas: "seats" },
        total: 2,
        cut: false,
        filters: {},
      });
    },
  };
  for (const question of ["Vagas em anel", "agora em pizza", "Mostre de novo"])
    await answer(
      actor,
      { question, history, conversation: shared },
      capture(events),
      new AbortController().signal,
    );
  assert.equal(bodies.length, 3);
  assert.match(bodies[2]!, /agora em pizza/u);
  assert.match(bodies[2]!.replaceAll("\\", ""), /"form":"pie"/u);
  assert.match(bodies[0]!, /"required":\[[^\]]*"form","extra","split","width","style"\]/u);
  assert.match(bodies[1]!, /agora em pizza/u);
  assert.match(bodies[1]!.replaceAll("\\", ""), /"form":"ring"/u);
  assert.match(history.archive[1]!.answer, /"form":"pie"/u);
  assert.deepEqual(
    events
      .filter((event) => event.type === "part")
      .map((event) => event.part.type === "chart" && event.part.form),
    ["ring", "pie", "pie"],
  );
});

const distribution: Conversation = {
  ...conversation,
  result: (id) =>
    id === "r99"
      ? conversation.result(id)
      : Promise.resolve({
          name: "calcular",
          columns: [
            { name: "faixa_etaria", type: "text" },
            { name: "percentual", type: "number" },
          ],
          rows: [
            { faixa_etaria: "Adultos", percentual: 60 },
            { faixa_etaria: "Adolescentes", percentual: 40 },
          ],
          // Shares of one total, as share calculates them.
          additive: ["percentual"],
          total: 2,
          cut: false,
          filters: {},
        }),
  keep: (result) => Promise.resolve({ id: "r5", result }),
};
const visual = {
  width: "full",
  style: null,
  result: "r4",
  title: "Inadimplentes por faixa etária",
};
const pie = {
  ...visual,
  type: "chart",
  ["x"]: "faixa_etaria",
  ["y"]: "percentual",
  form: "pie",
  extra: [],
  split: null,
};
/** Sent to the screen beside the piece, and never kept. */
const whole = { measureTotals: { percentual: 100 } };
const tableOnly = { ...visual, type: "table", columns: ["faixa_etaria", "percentual"] };
for (const [question, piece] of [
  ["Agora em pizza.", pie],
  ["Quero ver só em tabela, com total no fim, e sempre assim daqui pra frente.", tableOnly],
] as const) {
  void test("delivers and remembers a visual alone: " + question, async () => {
    const history: History = {
      messages: [],
      archive: [
        {
          ids: ["r4"],
          question: "Faixas?",
          answer: "Distribuição",
          calls: new Map(),
          table: undefined,
        },
      ],
    };
    const events: AnswerEvent[] = [];
    let calls = 0;
    const answer = replay(() => {
      calls++;
      if (piece === pie && calls === 1)
        return calculationCall({
          ids: ["r4"],
          motor: "steps",
          steps: JSON.stringify([{ op: "group", by: [], metrics: { linhas: "count" } }]),
        });
      return Promise.resolve(catalogStream(false, { answer: JSON.stringify({ parts: [piece] }) }));
    });
    const delivered = await answer(
      actor,
      { question, history, conversation: distribution },
      capture(events),
      new AbortController().signal,
    );
    assert.equal(calls, piece === pie ? 2 : 1);
    const shown = piece === pie ? { ...piece, ...whole } : piece;
    assert.deepEqual(delivered, [shown]);
    assert.deepEqual(events.slice(-2), [
      { type: "part", position: 0, part: shown },
      { type: "done" },
    ]);
    assert.deepEqual(JSON.parse(history.archive.at(-1)!.answer), { parts: [piece] });
    assert.match(JSON.stringify(history.messages), /Inadimplentes por faixa etária/u);
  });
}

/** Invented revenue by teacher, as calcular returns it. */
function earned(rows: object[], additive: string[]): object {
  return {
    name: "calcular",
    rows,
    total: rows.length,
    additive,
    columns: [
      { name: "professor", type: "text" },
      { name: "mes", type: "text" },
      { name: "valor", type: "number" },
    ],
    filters: {},
    cut: false,
  };
}

void test("remembers why a chart did not appear as asked until someone asks", async () => {
  const teachers = Array.from(
    { length: 12 },
    (_item, index) => "Professor Exemplo " + String(index),
  );

  const months = ["2026-01", "2026-02", "2026-03"];
  const results: Record<string, object> = {
    r1: earned(
      teachers.map((professor, index) => ({ professor, mes: null, valor: index + 1 })),
      ["valor"],
    ),
    r2: earned(
      teachers.flatMap((professor) => months.map((mes) => ({ professor, mes, valor: 1 }))),
      ["valor"],
    ),
  };
  const local: Conversation = {
    ...conversation,
    result: (id) => Promise.resolve(results[id] as Awaited<ReturnType<Conversation["result"]>>),
  };
  const chart = { ...pie, title: "Receita", result: "r1", ["x"]: "professor", ["y"]: "valor" };
  const line = { ...chart, form: "line" };
  const replies = [
    [{ ...chart, form: "bar" }],
    // Refused twice: the first answer and its one correction.
    [text, line],
    [text, line],
    [text, { ...line, result: "r2", ["x"]: "mes", split: "professor" }],
    [text],
  ];
  const bodies: string[] = [];
  const answer = replay((_url, init) => {
    const parts = replies[bodies.length]!;
    bodies.push(serializedBody(init?.body));
    return Promise.resolve(catalogStream(false, { answer: JSON.stringify({ parts }) }));
  });
  const history: History = { archive: [], messages: [] };
  const answers = [];
  for (const question of [
    "Receita por professor",
    "Em linha",
    "Mês a mês",
    "Por que não apareceu?",
  ])
    answers.push(
      await answer(
        actor,
        { question, history, conversation: local },
        capture([]),
        new AbortController().signal,
      ),
    );
  assert.equal(bodies.length, 5);
  assert.deepEqual(
    answers.map((parts) => parts.map(({ type }) => type)),
    [["chart"], ["text", "table", "text"], ["text", "chart"], ["text"]],
  );
  const asked = bodies[4]!;
  assert.match(
    asked,
    /“Em linha”: Não apareceu como pedido: gráfico de linha, porque falta uma data/u,
  );
  assert.match(asked, /“Mês a mês”: Adaptado: gráfico de linha com 12 séries/u);
});

void test("diagnoses an empty answer without recording its rejected content", async () => {
  const failures: object[] = [];
  const answer = replay(
    () =>
      Promise.resolve(
        catalogStream(false, {
          answer: JSON.stringify({
            parts: [
              { type: "text", text: " " },
              { type: "text", title: "private title" },
            ],
          }),
        }),
      ),
    failures,
  );
  const history: History = { archive: [], messages: [] };
  const events: AnswerEvent[] = [];
  await answer(
    actor,
    { history, question: "private question", conversation },
    capture(events),
    new AbortController().signal,
  );
  assert.deepEqual(events, [{ type: "failed", reason: "failed" }]);
  assert.deepEqual(history.archive, []);
  assert.match(JSON.stringify(failures), /"cause":"empty_answer"/u);
  assert.doesNotMatch(JSON.stringify(failures), /private|r99/u);
});

void test("only trusts fixed causes from the engine, never provider error names or messages", () => {
  const timing = { step: 2, startedAt: performance.now() };
  const failure = new EngineError("stream_abort");
  failure.message = "private data";
  assert.equal(failureDetails(failure, timing).cause, "stream_abort");
  const spoof = Object.assign(new Error("stream_abort"), {
    name: "EngineError",
    reason: "private data",
  });
  assert.equal(failureDetails(spoof, timing).cause, undefined);
});

void test("records a non-stop provider finish as an incomplete answer", async () => {
  const failures: object[] = [];
  const answer = replay(async () => {
    const stream = await catalogStream(false, { answer: JSON.stringify({ parts: [text] }) }).text();
    return new Response(
      stream
        .replace("response.completed", "response.incomplete")
        .replace(
          '"status":"completed"',
          '"status":"incomplete","incomplete_details":{"reason":"max_output_tokens"}',
        ),
      { headers: { "content-type": "text/event-stream" } },
    );
  }, failures);
  const events: AnswerEvent[] = [];
  await answer(
    actor,
    { history: { archive: [], messages: [] }, conversation, question: "Resumo" },
    capture(events),
    new AbortController().signal,
  );
  assert.deepEqual(events, [{ type: "failed", reason: "failed" }]);
  assert.match(JSON.stringify(failures), /incomplete_answer/u);
});

void test("explains a refused visual and presents a compatible alternative in the single rewrite", async () => {
  const history: History = { archive: [], messages: [] };
  const requests: string[] = [];
  const explanation = {
    type: "text",
    text: "As faixas são categorias, então vou compará-las em barras.",
  };
  const replacement = [explanation, { ...pie, form: "bar" }];
  const answer = replay((_url, init) => {
    requests.push(serializedBody(init?.body));
    const parts = requests.length === 1 ? [{ ...pie, form: "line" }] : replacement;
    return Promise.resolve(catalogStream(false, { answer: JSON.stringify({ parts }) }));
  });
  const delivered = await answer(
    actor,
    { history, question: "Em linha, por favor.", conversation: distribution },
    capture([]),
    new AbortController().signal,
  );
  assert.deepEqual(delivered, [explanation, { ...pie, form: "bar", ...whole }]);
  assert.equal(requests.length, 2);
  assert.match(requests[1]!, /data ou mês/u);
  assert.match(requests[1]!, /"tool_choice":"none"/u);
  assert.deepEqual(JSON.parse(history.archive[0]!.answer), { parts: replacement });
});

void test("takes a corrected chart sent without words over the table that stood in for it", async () => {
  const history: History = { archive: [], messages: [] };
  const bars = { ...pie, form: "bar" };
  let calls = 0;
  const answer = replay(() => {
    calls++;
    const parts = [calls === 1 ? { ...pie, form: "line" } : bars];
    return Promise.resolve(catalogStream(false, { answer: JSON.stringify({ parts }) }));
  });
  const delivered = await answer(
    actor,
    { history, question: "Em linha, por favor.", conversation: distribution },
    capture([]),
    new AbortController().signal,
  );
  assert.equal(calls, 2);
  assert.partialDeepStrictEqual(delivered, [bars]);
  assert.deepEqual(JSON.parse(history.archive[0]!.answer), { parts: [bars] });
});

for (const retry of [invalid, pie]) {
  void test(
    "offers a safe alternative after a refused table followed by " + retry.type,
    async () => {
      const history: History = { archive: [], messages: [] };
      let calls = 0;
      const answer = replay(() => {
        calls++;
        return Promise.resolve(
          catalogStream(false, {
            answer: JSON.stringify({ parts: [calls === 1 ? invalid : retry] }),
          }),
        );
      });
      const delivered = await answer(
        actor,
        { history, question: "Só a tabela.", conversation: distribution },
        capture([]),
        new AbortController().signal,
      );
      assert.equal(calls, 2);
      assert.equal(delivered[0]?.type, "text");
      assert.match(JSON.stringify(delivered), /Posso resumir/u);
      assert.doesNotMatch(JSON.stringify(history), /r99|correção|inexistente/u);
      assert.deepEqual(JSON.parse(history.archive[0]!.answer), { parts: delivered });
    },
  );
}

for (const [scenario, cause] of [
  ["malformed JSON", "invalid_tool_input"],
  ["null", "invalid_tool_input"],
  ["unknown name", "unknown_tool"],
] as const) {
  void test("uses the next ordinary step to recover from " + scenario, async () => {
    const history: History = { archive: [], messages: [] };
    const failures: object[] = [];
    const requests: string[] = [];
    const answer = replay(async (_url, init) => {
      requests.push(serializedBody(init?.body));
      if (requests.length > 1)
        return catalogStream(false, { answer: JSON.stringify({ parts: [text] }) });
      const raw = await catalogStream(true, { key: "privateData" }).text();
      let stream = raw.replaceAll("privateData", String.raw`privateData\\q`);
      if (scenario === "unknown name") stream = raw.replaceAll("consultar", "privateTool");
      if (scenario === "null")
        stream = raw.replaceAll(
          JSON.stringify(JSON.stringify({ pedido: { key: "privateData", input: {} } })),
          '"null"',
        );
      return new Response(stream, { headers: { "content-type": "text/event-stream" } });
    }, failures);
    const delivered = await answer(
      actor,
      { history, question: "Resumo", conversation },
      capture([]),
      new AbortController().signal,
    );
    assert.deepEqual(delivered, [text]);
    assert.equal(requests.length, 2);
    assert.match(requests[1]!, /Chamada inválida/u);
    assert.match(requests[1]!, /"tool_choice":"auto"/u);
    assert.equal(failures.length, 1);
    assert.partialDeepStrictEqual(failures[0], { step: 1, cause });
    assert.doesNotMatch(
      JSON.stringify([requests[1], history, failures]),
      /privateData|privateTool/u,
    );
  });
}

function rejectCalculation(event: AnswerEvent): Promise<void> {
  return event.type === "calculating"
    ? Promise.reject(new Error("privateData"))
    : Promise.resolve();
}
void test("distinguishes a local tool abort without recording its message", async () => {
  const failures: object[] = [];
  const answer = replay(() => calculationCall({ ids: ["r1"] }), failures);
  const history: History = { archive: [], messages: [] };
  assert.deepEqual(
    await answer(
      actor,
      { history, question: "Resumo", conversation },
      rejectCalculation,
      new AbortController().signal,
    ),
    [],
  );
  assert.match(JSON.stringify(failures), /tool_abort/u);
  assert.doesNotMatch(JSON.stringify(failures), /privateData/u);
});

void test("preserves Markdown around authorized class and person references", async () => {
  const book = createAliasBook();
  const aliases = new Aliases(
    book,
    new Map([
      ["class", { kind: "TURMA", name: "Kids A" }],
      ["student", { kind: "ALUNO", name: "Alice Sousa" }],
    ]),
  );
  const group = aliases.token("class");
  const person = aliases.token("student");
  book.mentions.add(group);
  book.mentions.add(person);
  const markdown = "## Turmas\n- **" + group + "**\n- **" + person + "**\n- Outra\n> Confira";
  const parts = [{ type: "text", text: markdown }];
  const answer = replay(() =>
    Promise.resolve(catalogStream(false, { answer: JSON.stringify({ parts }) })),
  );
  const history: History = { archive: [], messages: [] };
  const delivered = await answer(
    actor,
    {
      history,
      question: "Resumo",
      conversation: {
        ...conversation,
        deliver: (value) => Promise.resolve(aliases.deliver(value)),
      },
    },
    capture([]),
    new AbortController().signal,
  );
  assert.deepEqual(delivered, [
    { type: "text", text: "## Turmas\n- **Kids A**\n- **Alice Sousa**\n- Outra\n> Confira" },
  ]);
  assert.deepEqual(JSON.parse(history.archive[0]!.answer), { parts });
});

async function repeatVisual(piece: object, source = distribution): Promise<object[]> {
  let requests = 0;
  const history: History = { archive: [], messages: [] };
  const answer = replay(() => {
    requests++;
    return Promise.resolve(catalogStream(false, { answer: JSON.stringify({ parts: [piece] }) }));
  });
  const delivered = await answer(
    actor,
    { history, question: "Mostre", conversation: source },
    capture([]),
    new AbortController().signal,
  );
  assert.equal(requests, 2);
  const kept = delivered.map((part) =>
    part.type === "chart"
      ? Object.fromEntries(Object.entries(part).filter(([key]) => key !== "measureTotals"))
      : part,
  );
  assert.deepEqual(JSON.parse(history.archive[0]!.answer), { parts: kept });
  return delivered;
}

void test("keeps the table and bars when a requested total would sum percentages", async () => {
  const style = {
    sort: null,
    bars: ["percentual"],
    rows: null,
    groupBy: null,
    emphasis: null,
    totals: ["percentual"],
    density: "compact",
  };
  const rates: Conversation = {
    ...distribution,
    result: async (id) => ({ ...(await distribution.result(id)), additive: [] }),
  };
  const delivered = await repeatVisual({ ...tableOnly, style }, rates);
  assert.deepEqual(delivered[0], { ...tableOnly, style: { ...style, totals: [] } });
  assert.match(JSON.stringify(delivered[1]), /coluna 2 porque percentuais não se somam/u);
});

void test("keeps a chart after a second invalid style without inventing a different form", async () => {
  const delivered = await repeatVisual({ ...pie, style: { palette: "invalid" } });
  assert.deepEqual(delivered, [{ ...pie, ...whole }]);
});

void test("explains an impossible form and gives a plain table after a second refusal", async () => {
  const delivered = await repeatVisual({ ...pie, form: "line" });
  assert.match(JSON.stringify(delivered[0]), /datas ou meses/u);
  assert.deepEqual(delivered[1], { ...tableOnly, title: "Dados da consulta" });
});

void test("falls back to the requested measure as a table for a multirow indicator", async () => {
  const delivered = await repeatVisual({
    type: "numbers",
    width: "full",
    items: [{ result: "r4", column: "percentual", label: "Percentual", compare: null }],
  });
  assert.deepEqual(delivered[1], {
    ...tableOnly,
    title: "Dados da consulta",
    columns: ["percentual"],
  });
});
