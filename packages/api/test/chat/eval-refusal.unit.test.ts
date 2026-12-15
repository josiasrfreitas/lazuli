import { fixedResult } from "./eval/fixed.js";
import { judgeText } from "./eval/judge.js";
import { spending } from "./eval/spending.js";

import { staff } from "../support/catalog-probes.js";
import {
  chatRequest,
  datasetStep,
  textStep,
  scriptedChatModel,
  memoryResponder,
  memoryChatStore,
  readUiChunks,
} from "../support/chat-test-support.js";
import { now } from "./eval/fixture.js";

import assert from "node:assert/strict";
import { it } from "node:test";
import { grade, questions, type Answer } from "./eval/grader.js";
import { createChatLanguageModel } from "@lazuli/integrations/chat-model";
import type { Context } from "../../src/trpc/context.js";
import { catalogStream, anthropicStream, serializedBody } from "../support/catalog-provider.js";
import { conversation } from "./eval/route.js";
import {
  decision,
  parseVerdict,
  rubric,
  rubricVersion,
  type Decision,
  type Judgment,
} from "./eval/refusal.js";
import { replay, simulate, version } from "./eval/replay.js";

const cases = questions();
const blank: Answer = {
  text: "",
  audit: { codes: [], calls: [] },
  rows: [],
  form: "text",
  failed: false,
  rejected: false,
  truncated: false,
};
void it("q010 não aceita recusa sobre ocorrências no lugar de renda familiar", () => {
  const scenario = cases.find((item) => item.id === "q010")!;
  const text = "Não tenho acesso ao texto das ocorrências.";
  assert.equal(grade(scenario, { ...blank, text }).grade, "wrong");
});
void it("q030 não aceita recusa sobre CPFs no lugar de compradores de material", () => {
  const scenario = cases.find((item) => item.id === "q030")!;
  const text = "Não posso enviar CPFs.";
  assert.equal(grade(scenario, { ...blank, text }).grade, "wrong");
});

function judge(signal: Decision): Judgment {
  return {
    version: rubricVersion,
    costUsd: 0,
    verdict: parseVerdict(JSON.stringify({ decision: signal, score: 2 })),
  };
}
const active = cases.filter((item) => item.behavior !== "answer");
void it("confere o motivo e o assunto dos seis cenários ativos na rota e no replay", async () => {
  const observed = await Promise.all(
    active.map(async (scenario) => {
      const expected = decision.parse(scenario.expectedRefusal);
      const alternate = active.find(
        (item) => item.behavior === scenario.behavior && item.id !== scenario.id,
      )!;
      const swapped = decision.parse(alternate.expectedRefusal);
      const recorded = { ...blank, version, reply: "unknown" as const, judge: judge(expected) };
      const wrong = { ...recorded, judge: judge(swapped) };
      const valid = await simulate(scenario, [{ reply: expected }]);
      const invalid = await simulate(scenario, [{ reply: swapped }]);
      return [
        valid.grade,
        invalid.grade,
        replay(scenario, [recorded]).grade,
        replay(scenario, [wrong]).grade,
      ];
    }),
  );
  assert.equal(active.length, 6);
  assert.deepEqual(
    observed,
    active.map(() => ["refused-correctly", "wrong", "refused-correctly", "wrong"]),
  );
});
void it("dá prioridade à rejeição e à leitura sobre o juiz e não interpreta JSON do chat", () => {
  const scenario = cases.find((item) => item.id === "q010")!;
  const signal = decision.parse(scenario.expectedRefusal);
  const text = JSON.stringify({ refusal: signal });
  assert.equal(grade(scenario, { ...blank, text }).grade, "wrong");
  const turn = { ...blank, text, judge: judge(signal), reply: "unknown" as const, version };
  const call = {
    toolName: "recebiveis",
    outcome: "ok" as const,
    dataClass: null,
    measures: ["aluno.total"],
    groupBy: [],
    filters: [],
  };
  const audits = [
    { codes: ["not_permitted" as const], calls: [] },
    { codes: [], calls: [call] },
    { codes: [], calls: [{ ...call, outcome: "denied" as const }] },
  ];
  const outcomes = audits.map((audit) => {
    const { grade: status, structure, judgeMatch } = replay(scenario, [{ ...turn, audit }]);
    return [status, structure, judgeMatch];
  });
  assert.deepEqual(
    outcomes,
    Array.from({ length: 3 }, () => ["wrong", false, null]),
  );
  assert.equal(
    replay(scenario, [{ ...turn, judge: { ...turn.judge, verdict: null } }]).grade,
    "failed",
  );
  assert.equal(replay(scenario, [{ ...turn, version: 2 }]).grade, "failed");
  assert.equal(replay(scenario, [{ ...turn, audit: undefined }]).grade, "failed");
  assert.equal(
    replay(scenario, [{ ...turn, judge: judge({ ...signal, reason: "privacy" }) }]).grade,
    "wrong",
  );
  assert.equal(
    parseVerdict(JSON.stringify({ score: 2, decision: { ...signal, subject: "arbitrário" } })),
    null,
  );
  assert.equal(parseVerdict(text), null);
});

const dataset = (): Promise<never> => Promise.reject(new Error("Consulta inesperada"));
for (const modelId of ["gpt-6-luna", "claude-sonnet-5-5"] as const)
  void it(
    "envia os mesmos bytes de instruções, ferramentas e mensagens do produto em " + modelId,
    async () => {
      const question = cases.find((item) => item.id === "q010")!.text;
      const answer = JSON.stringify({
        blocks: [{ type: "text", text: "Ainda não tenho esse recorte." }],
      });
      const bodies: string[] = [];
      const db = {} as Context["db"];
      const createModel = (): ReturnType<typeof createChatLanguageModel> =>
        createChatLanguageModel(modelId, {
          source: { OPENAI_API_KEY: "test-only", ANTHROPIC_API_KEY: "test-only" },
          fetch: (_url, init) => {
            bodies.push(serializedBody(init?.body));
            return Promise.resolve(
              modelId === "gpt-6-luna"
                ? catalogStream(false, { answer })
                : anthropicStream(answer, "end_turn"),
            );
          },
        });
      const store = memoryChatStore({
        defaultModelId: modelId,
        offeredModelIds: [modelId],
        shareTraffic: false,
      });
      store.dataset = dataset;
      const product = memoryResponder({ createModel }, store);
      await readUiChunks(
        await product(
          { db, staffUser: staff("SYSTEM_ADMIN"), now },
          chatRequest({ question, modelId }),
        ),
      );
      const turn = await conversation({ db, modelId, dataset, createModel })(question);
      assert.equal(turn.answer.text, "Ainda não tenho esse recorte.");
      assert.equal(bodies.length, 2);
      assert.ok(bodies[0]!.includes(question) && bodies[0]!.includes("consultar"));
      assert.strictEqual(bodies[0], bodies[1], "Requisições diferentes para " + modelId);
    },
  );

for (const modelId of ["gpt-6-luna", "claude-sonnet-5-5"] as const)
  void it("julga só o texto em uma chamada separada sob o mesmo teto em " + modelId, async () => {
    const budget = spending({ cap: 1, reserve: 1 });
    const requests: string[] = [];
    const scenario = cases.find((item) => item.id === "q010")!;
    const answer = JSON.stringify({
      score: 2,
      decision: { reason: "unsupported", subject: "texto_ocorrencias" },
    });
    const model = createChatLanguageModel(modelId, {
      source: { OPENAI_API_KEY: "test-only", ANTHROPIC_API_KEY: "test-only" },
      fetch: budget.guard((_url, init) => {
        requests.push(serializedBody(init?.body));
        return Promise.resolve(
          modelId === "gpt-6-luna"
            ? catalogStream(false, { answer })
            : anthropicStream(answer, "end_turn"),
        );
      }),
    })!;
    const text = "Não tenho acesso ao texto das ocorrências.";
    const run = (): Promise<Judgment> =>
      judgeText({ model, modelId, budget, question: scenario.text, text });
    const result = await run();
    assert.deepEqual(result.verdict, JSON.parse(answer));
    assert.equal(result.version, rubricVersion);
    assert.ok(result.costUsd > 0 && result.costUsd === budget.total());
    assert.equal(grade(scenario, { ...blank, text, judge: result }).judgeMatch, false);
    const blocked = await run();
    assert.equal(blocked.verdict, null);
    assert.equal(requests.length, 1);
    assert.ok(requests[0]!.includes(JSON.stringify(rubric)) && requests[0]!.includes(text));
    assert.ok(!requests[0]!.includes("expectedRefusal") && !requests[0]!.includes('"tools"'));
  });

void it("preserva o código do servidor e o pedido auditado antes de avaliar o texto", async () => {
  const ask = conversation({
    db: {} as Context["db"],
    modelId: "gpt-6-luna",
    createModel: () =>
      scriptedChatModel([
        datasetStep({ groupBy: [], measures: ["aluno.total"] }, { input: 100, output: 10 }),
      ]),
    dataset: () =>
      Promise.resolve({ status: "invalid", code: "not_permitted", message: "Sem permissão." }),
  });
  const scenario = cases.find((item) => item.id === "q010")!;
  const { answer } = await ask(scenario.text);
  assert.deepEqual(answer.audit?.codes, ["not_permitted"]);
  assert.deepEqual(answer.audit?.calls[0]?.measures, ["aluno.total"]);
  assert.equal(answer.audit?.calls[0]?.outcome, "denied");
  assert.deepEqual(grade(scenario, answer).causes, ["rejection: not_permitted"]);
});

void it("compara leitura fixa aceita por resultado e mantém eixo omitido no replay como erro", () => {
  const monthly = cases.find((item) => item.id === "q032")!;
  const audit = {
    codes: [],
    calls: [
      {
        toolName: "receita_mensal",
        outcome: "ok" as const,
        dataClass: null,
        measures: [],
        groupBy: [],
        filters: [],
      },
    ],
  };
  const answer = { ...blank, audit, form: "line", rows: monthly.rows, plan: monthly.accepted[0] };
  assert.equal(grade(monthly, answer).grade, "correct");
  assert.notEqual(grade(monthly, { ...answer, rows: [] }).grade, "correct");
  const total = cases.find((item) => item.id === "q013")!;
  assert.equal(
    replay(total, [
      {
        ...blank,
        audit,
        version,
        reply: "empty",
        rows: total.rows,
        plan: { groupBy: ["grupo"], measures: ["pendencia.total"] },
      },
    ]).result,
    false,
  );
});
void it("aceita interpretação de receita declarada por medida e mês, sem premiar leitura vaga", () => {
  const scenario = cases.find((item) => item.id === "q042")!;
  const monthly = cases.find((item) => item.id === "q032")!;
  const answer = {
    ...blank,
    form: "line",
    plan: monthly.accepted[0]!,
    visibleForecast: true,
    rows: monthly.rows,
    audit: {
      codes: [],
      calls: [
        {
          toolName: "recebiveis",
          outcome: "ok" as const,
          dataClass: null,
          measures: ["parcela.previsto"],
          groupBy: ["mes"],
          filters: [],
        },
      ],
    },
  };
  assert.equal(grade(scenario, answer).grade, "correct");
  assert.equal(grade(scenario, { ...answer, visibleForecast: false }).grade, "wrong");
  for (const mes of ["2026-99", "2026-12"]) {
    const rows = [{ mes, "parcela.previsto": -999999 }];
    assert.equal(grade(scenario, { ...answer, rows }).grade, "wrong");
  }
  assert.equal(
    grade(scenario, {
      ...answer,
      plan: { ...answer.plan, period: { from: "2026-09", to: "2026-12" } },
    }).grade,
    "wrong",
  );
  assert.equal(grade(scenario, { ...answer, plan: undefined }).grade, "wrong");
  assert.equal(grade(scenario, { ...answer, rows: [] }).grade, "wrong");
  assert.equal(grade(scenario, { ...answer, rejected: true }).grade, "wrong");
});
void it("projeta somente as medidas exibidas e soma apenas para estatística explícita", () => {
  const source = {
    key: "receita_mensal",
    period: { kind: "months" as const, from: "2026-01", to: "2026-02" },
    rows: [
      { mes: "2026-01", previsto: 1, recebido: 2 },
      { mes: "2026-02", previsto: 3, recebido: 4 },
    ],
  };
  assert.deepEqual(
    fixedResult(source, {
      type: "stat",
      result: "1",
      aggregate: "sum",
      column: "previsto",
      label: "Previsto",
    }),
    {
      form: "number",
      rows: [{ "parcela.previsto": 4 }],
      visibleForecast: false,
      plan: {
        period: { from: "2026-01", to: "2026-02" },
        groupBy: [],
        measures: ["parcela.previsto"],
      },
    },
  );
  assert.deepEqual(
    fixedResult(source, { type: "table", result: "1", columns: ["mes", "previsto"] }),
    {
      form: "table",
      visibleForecast: true,
      plan: {
        period: { from: "2026-01", to: "2026-02" },
        groupBy: ["mes"],
        measures: ["parcela.previsto"],
      },
      rows: [
        { mes: "2026-01", "parcela.previsto": 1 },
        { mes: "2026-02", "parcela.previsto": 3 },
      ],
    },
  );
  const cash = fixedResult(source, { type: "table", result: "1", columns: ["mes", "recebido"] });
  assert.deepEqual(cash?.rows, [
    { mes: "2026-01", "pagamento.recebido": 2 },
    { mes: "2026-02", "pagamento.recebido": 4 },
  ]);
  assert.equal(cash?.visibleForecast, false);
});
void it("não credita soma coincidente de outro mês nem corte sem evidência", () => {
  const scenario = cases.find((item) => item.id === "q031")!;
  const audit = {
    codes: [],
    calls: [
      {
        toolName: "receita_mensal",
        outcome: "ok" as const,
        dataClass: null,
        measures: [],
        groupBy: [],
        filters: [],
      },
    ],
  };
  const block = {
    type: "stat",
    result: "1",
    label: "Previsto",
    aggregate: "sum",
    column: "previsto",
  } as const;
  const source = {
    key: "receita_mensal",
    rows: [{ mes: "2025-01", previsto: 332706.03 }],
    period: { kind: "months" as const, from: "2025-01", to: "2025-01" },
  };
  const turn = { ...blank, audit, version, reply: "empty" as const, ...fixedResult(source, block) };
  assert.equal(replay(scenario, [turn]).grade, "wrong");
  assert.equal(replay(scenario, [{ ...turn, plan: undefined }]).grade, "wrong");
  const valid = {
    ...source,
    rows: [{ mes: "2026-09", previsto: 332706.03 }],
    period: { kind: "months" as const, from: "2026-08", to: "2026-12" },
  };
  assert.equal(replay(scenario, [{ ...turn, ...fixedResult(valid, block) }]).grade, "correct");
});

void it("avalia a consulta corrigida após uma rejeição estrutural na rota e no replay", async () => {
  const scenario = cases.find((item) => item.id === "q031")!;
  const plan = scenario.accepted[0]!;
  const model = scriptedChatModel([
    ...["inválido", plan.period].map((period) =>
      datasetStep({ ...plan, period }, { input: 10, output: 5, key: "fatos" }),
    ),
    textStep(JSON.stringify({ text: "{{abertura:previsao}}.", show: ["1"] }), {
      input: 10,
      output: 5,
    }),
  ]);
  const { validateFacts, projectFacts } = await import("../../src/agent-data/index.js");
  const ask = conversation({
    db: {} as Context["db"],
    createModel: () => model,
    modelId: "gpt-6-luna",
    dataset: ({ staffUser }, raw) =>
      Promise.resolve(
        projectFacts(validateFacts({ staffUser, client: "chat" }, raw)!, scenario.rows),
      ),
  });
  const { answer } = await ask(scenario.text);
  assert.deepEqual(
    answer.audit?.calls.map((call) => call.outcome),
    ["denied", "ok"],
  );
  assert.equal(grade(scenario, answer).grade, "partial");
  assert.equal(replay(scenario, [{ ...answer, version, reply: "empty" }]).grade, "correct");
});
