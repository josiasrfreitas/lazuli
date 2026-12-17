import assert from "node:assert/strict";
import { it } from "node:test";
import { composition, table, transform, Refusal } from "../../src/chat/compose.js";
import type { Evidence } from "../../src/chat/evidence.js";
import { projectFacts, validateFacts } from "../../src/agent-data/index.js";
import { evidenceFor } from "../../src/chat/evidence.js";
import { staff } from "../support/catalog-probes.js";
const forecast = "parcela.previsto";
const balance = "parcela.saldo";
const axis = "mes";
const source = "1";
function sample(): Evidence {
  const request = validateFacts(
    { staffUser: staff("SYSTEM_ADMIN"), client: "chat" },
    { dataset: "recebiveis", measures: [forecast, balance], groupBy: [axis] },
  )!;
  const result = projectFacts(request, [
    { mes: "2026-01", [forecast]: 0.3, [balance]: 0.1 },
    { mes: "2026-02", [forecast]: 0.7, [balance]: 0.2 },
  ]);
  if (result.status !== "ok") throw new Error("Resultado ausente");
  return evidenceFor(request, { result, today: "2026-12-15" });
}
void it("filtra, ordena, limita e mantém rótulo e origem", () => {
  const result = transform(table(source, sample()), {
    source,
    filter: { column: forecast, test: "gt", value: 0 },
    order: { column: forecast, direction: "desc", limit: 1, rank: true },
    select: [{ column: "rank" }, { column: forecast, alias: "Plano" }],
  });
  assert.deepEqual(result.entries[0]?.values, { mes: "2026-02", rank: 1, [forecast]: 0.7 });
  assert.deepEqual(result.entries[0]?.refs[forecast], ["1:1:" + forecast]);
  assert.match(result.fields[1]!.label, /Plano.*Previsto/u);
});
void it("usa decimais e preserva todas as parcelas da participação", () => {
  const result = transform(table(source, sample()), {
    source,
    compute: { op: "diff", column: forecast, base: balance },
  });
  assert.equal(result.entries[0]?.values.diff, 0.2);
  const share = transform(table(source, sample()), {
    source,
    compute: { op: "share", column: forecast },
  });
  assert.equal(share.entries[0]?.values.share, 30);
  assert.equal(share.entries[0]?.refs.share?.length, 2);
});
void it("cruza por grupo mesmo fora de ordem, recusa duplicatas e mistura de caixa", () => {
  const right = sample();
  right.rows.reverse();
  const request = {
    source,
    join: "2",
    compute: { op: "variation", column: forecast, base: "b." + forecast },
  } as const;
  const joined = transform(table(source, sample()), { ...request, right: table("2", right) });
  assert.equal(joined.entries[0]?.values.variation, 0);
  right.fields[0]!.population = "pagamento";
  assert.throws(
    () => transform(table(source, sample()), { ...request, right: table("2", right) }),
    Refusal,
  );
  right.rows.push(right.rows[0]!);
  assert.throws(
    () => transform(table(source, sample()), { ...request, right: table("2", right) }),
    Refusal,
  );
});
void it("pivota, soma e cria faixas sem aceitar totais distintos", () => {
  const data = sample();
  const pivot = transform(table(source, data), {
    source,
    compute: { op: "pivot", column: forecast, axis },
  });
  assert.deepEqual(pivot.entries[0]?.values, { p0: 0.3, p1: 0.7 });
  const step = { source, compute: { op: "subtotal" as const, column: forecast, by: [] } };
  assert.equal(transform(table(source, data), step).entries[0]?.values[forecast], 1);
  assert.equal(
    transform(table(source, data), {
      source,
      compute: { op: "bucket", column: forecast, threshold: 0.5 },
    }).entries[0]?.values.bucket,
    "< 0.5",
  );
  data.fields[0]!.additive = false;
  assert.throws(() => transform(table(source, data), step), Refusal);
  assert.equal(composition.safeParse({ source, sql: "invalid" }).success, false);
});

import {
  chatRequest,
  composeStep,
  datasetStep,
  memoryChatStore,
  memoryResponder,
  scriptedChatModel,
  textStep,
} from "../support/chat-test-support.js";
import { contextFor } from "../support/support.js";
import { historyMessages, messageText } from "../../src/chat/history.js";
const usage = { input: 10, output: 5 };
const access = staff("SYSTEM_ADMIN");
const question = "Mostre as diferenças.";
void it("publica blocos em ordem, descarta título contraditório e reautoriza o histórico", async () => {
  const store = memoryChatStore();
  let reads = 0;
  store.dataset = ({ staffUser }, input) => {
    reads++;
    return Promise.resolve(
      projectFacts(validateFacts({ staffUser, client: "chat" }, input)!, sample().rows),
    );
  };
  const model = scriptedChatModel([
    datasetStep({ measures: [forecast, balance], groupBy: [axis] }, usage),
    composeStep({ source, compute: { op: "diff", column: forecast, base: balance } }, usage),
    textStep(
      JSON.stringify({
        text: "{{2:0:diff}}.",
        show: ["2", "1"],
        headlines: { "2": "Despesas de março", "1": "Previsto por mês" },
        emphasis: { "2": ["diff", "absent"] },
      }),
      usage,
    ),
  ]);
  const response = await memoryResponder({ createModel: () => model }, store)(
    contextFor(access),
    chatRequest({ question }),
  );
  const body = await response.text();
  assert.equal(reads, 1);
  assert.match(body, /R\$ 0,20|R\$ 0,2/u);
  assert.match(body, /"emphasis":\["diff"\]/u);
  assert.doesNotMatch(body, /Despesas de março/u);
  assert.ok(body.indexOf('"trace"') < body.indexOf("Previsto por mês"));
  const calls = store.records.at(-1)!.toolCalls;
  assert.deepEqual(calls[1]?.input.operations, ["diff"]);
  assert.deepEqual(calls[1]?.input, { operations: ["diff"], rowCount: 2 });
  const entry = { role: "ASSISTANT", text: messageText(store.records.at(-1)!), toolCalls: calls };
  assert.equal(historyMessages([entry], staff("SECRETARY")).length, 0);
  assert.match(JSON.stringify(historyMessages([entry], access)), /diff/u);
});

void it("reorganiza o histórico sem ler a base e sem enviar o apelido ao provedor", async () => {
  const store = memoryChatStore();
  const prior = sample();
  prior.displayed = true;
  const history = historyMessages(
    [
      {
        role: "ASSISTANT",
        text: messageText({ text: "Tabela.", memory: [prior] }),
      },
    ],
    access,
  );
  const start = store.startTurn;
  store.startTurn = async (turn) => {
    const state = await start(turn);
    return state && { ...state, history };
  };
  let reads = 0;
  store.dataset = () => {
    reads++;
    return Promise.resolve({ status: "error" });
  };
  const model = scriptedChatModel([
    composeStep(
      { source: "h1", select: [{ column: balance, alias: "Restante" }, { column: forecast }] },
      usage,
    ),
    textStep(JSON.stringify({ show: ["1"], text: "Veja a tabela." }), usage),
  ]);
  const response = await memoryResponder({ createModel: () => model }, store)(
    contextFor(access),
    chatRequest({ question }),
  );
  const body = await response.text();
  assert.equal(reads, 0);
  assert.match(body, /Restante \(Saldo cobrável\)/u);
  assert.doesNotMatch(JSON.stringify(model.doStreamCalls), /Restante/u);
  assert.equal(store.records.at(-1)?.toolCalls.length, 1);
});

import { composeReading, compositionAudit } from "../../src/chat/composed-reading.js";
import { checkSentences, sourceMap } from "../../src/chat/claims.js";
void it("calcula participação de pessoas com o total independente e recusa a soma dos grupos", () => {
  const people = "aluno.total";
  const grouped: Evidence = {
    ...sample(),
    id: "h1",
    fields: [{ name: people, label: "Alunos", scope: "Hoje", unit: "people" }],
    axes: [{ name: "trilha", label: "Trilha" }],
    rows: [
      { trilha: "A", [people]: 3 },
      { trilha: "B", [people]: 4 },
    ],
  };
  const total: Evidence = { ...grouped, id: "h2", axes: [], rows: [{ [people]: 5 }] };
  const request = { source: "h1", compute: { op: "share" as const, column: people, total: "h2" } };
  const context = { readings: [], history: [grouped, total], audit: compositionAudit(request) };
  const reading = composeReading(request, context);
  assert.equal(reading.result.rows[0]?.share, 60);
  assert.deepEqual(reading.trace?.groups?.total, ["h2:0:aluno.total"]);
  assert.throws(
    () => composeReading({ source: "h1", compute: { op: "share", column: people } }, context),
    Refusal,
  );
  assert.equal(
    checkSentences("{{sum(h1:*:aluno.total)}}.", {
      question: "",
      sources: sourceMap([], context.history),
    }).text,
    "",
  );
});
void it("compõe o catálogo mensal sem misturar vencimentos e caixa", () => {
  const item: Evidence = {
    ...sample(),
    id: "h1",
    request: {
      dataset: "fixed",
      key: "receita_mensal",
      measures: ["previsto", "recebido"],
      groupBy: [axis],
      filters: [],
    },
    fields: ["previsto", "recebido"].map((name) => ({
      name,
      label: name,
      scope: "Mês",
      unit: "money",
    })),
    rows: [{ mes: "2026-01", previsto: 20, recebido: 5 }],
  };
  const request = { source: "h1", select: [{ column: "previsto" }] };
  const context = { history: [item], readings: [], audit: compositionAudit(request) };
  assert.deepEqual(composeReading(request, context).result.rows, [
    { mes: "2026-01", previsto: 20 },
  ]);
  assert.throws(
    () =>
      composeReading(
        { ...request, compute: { op: "diff", column: "previsto", base: "recebido" } },
        context,
      ),
    Refusal,
  );
});
