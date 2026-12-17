import assert from "node:assert/strict";
import { test } from "node:test";

import { calculate } from "../../src/assistant/calculation/index.js";
import type { Result } from "../../src/assistant/result.js";
import { examples } from "../../scripts/lapis-criativo/layers-examples.js";
import { spokenGoal } from "../../scripts/lapis-criativo/layers-goal.js";
import { resultsFor } from "../../scripts/lapis-criativo/layers-results.js";
import {
  layeredChart,
  type Layer,
  type LayeredChart,
} from "../../scripts/lapis-criativo/layers-schema.js";
import { countsEvents, whollyRead } from "../../scripts/lapis-criativo/layers-zero.js";
import { meanOfWholeMonths } from "../../scripts/lapis-criativo/layers-mean.js";
import { scoreOf } from "../../scripts/lapis-criativo/lab-score.js";
import { reasonOf } from "../../scripts/lapis-criativo/lab-calculate.js";
import { resolveLayers, type Resolved } from "../../scripts/lapis-criativo/layers.js";
import type { DrawnSeries } from "../../scripts/lapis-criativo/layers-drawn.js";

function chartOf(id: string): LayeredChart {
  const found = examples.find((example) => example.id === id);
  assert.ok(found);
  return structuredClone(found.chart);
}
async function resolved(
  id: string,
  { chart = chartOf(id), messages }: { chart?: LayeredChart; messages?: string[] } = {},
): Promise<Resolved> {
  const { results, proof } = await resultsFor(id);
  return resolveLayers(chart, {
    load: async (name) => {
      const result = results.get(name);
      assert.ok(result, name);
      return result;
    },
    messages: messages ?? examples.filter((one) => one.id === id).map((one) => one.question),
    proof,
    labels: {},
    reveal: (text) => text,
    today: "2026-12-17",
  });
}
function seriesAt({ chart }: Resolved, index: number): DrawnSeries {
  const layer = chart?.panels[0]?.layers[index];
  assert.ok(layer && "stack" in layer);
  return layer;
}
function firstLayer(chart: LayeredChart): Extract<Layer, { split: string | null }> {
  const layer = chart.panels[0]?.layers[0];
  assert.ok(layer && "split" in layer);
  return layer;
}

for (const { id, chart } of examples)
  void test("draws the example " + id, async () => {
    assert.deepEqual(layeredChart.parse(chart), chart);
    const answer = await resolved(id);
    assert.deepEqual(answer.problems, []);
    assert.equal(answer.chart?.panels.length, chart.panels.length);
  });

void test("puts the semester before under this one", async () => {
  const previous = seriesAt(await resolved("semestres"), 1);
  assert.equal(previous.shifted, true);
  assert.deepEqual(
    previous.points.map(({ x, from, absent }) => [x, from, absent]),
    [
      ["2026-07", "2026-01", undefined],
      ["2026-08", "2026-02", undefined],
      ["2026-09", "2026-03", undefined],
      ["2026-10", "2026-04", undefined],
      ["2026-11", "2026-05", undefined],
      ["2026-12", "2026-06", undefined],
    ],
  );
});

void test("writes a counted month without rows as zero, and only a counted one", async () => {
  const drawn = await resolved("paineis");
  const layer = drawn.chart?.panels[1]?.layers[0] as DrawnSeries;
  assert.deepEqual(
    layer.points.map(({ y }) => y),
    [38, 21, 6, 0, 4, 2],
  );
  const { results, proof } = await resultsFor("paineis");
  const result = results.get("r3");
  const { call, source } = proof("r3");
  assert.ok(result && call && source);
  const proves = (change: object): boolean =>
    countsEvents(result, {
      x: "mes",
      y: "matriculas",
      proof: { call: { ...call, ...change }, source },
    });
  const grouped = { op: "group", by: ["mes"], metrics: { matriculas: "count" } };
  const steps = (...list: object[]): object => ({ steps: JSON.stringify(list) });
  const sql = (text: string): object => ({ motor: "sql", sql: text });
  assert.equal(proves({}), true);
  assert.equal(
    proves(sql("SELECT mes, COUNT(*) AS matriculas FROM r2 GROUP BY mes ORDER BY mes")),
    true,
  );
  for (const doubtful of [
    steps(grouped, { op: "filter", column: "matriculas", test: "gt", value: 5 }),
    steps({ op: "filter", column: "mes", test: "ne", value: "2026-10" }, grouped),
    steps(grouped, { op: "sort", column: "matriculas", limit: 3 }),
    sql("SELECT mes, COUNT(*) AS matriculas FROM r2 GROUP BY mes HAVING COUNT(*) > 5"),
    sql("SELECT mes, COUNT(*) AS matriculas FROM r2 WHERE mes < '2026-10' GROUP BY mes"),
    { ids: ["r1", "r2"] },
  ])
    assert.equal(proves(doubtful), false, JSON.stringify(doubtful));
});

void test("takes a month for read only when the read held all of it", () => {
  const read = { from: "2026-07-15", to: "2026-11-30", today: "2026-12-17" };
  assert.deepEqual(
    ["2026-07", "2026-08", "2026-11", "2026-12"].map((month) => whollyRead(month, read)),
    [false, true, true, false],
  );
  assert.equal(whollyRead("2026-12", { ...read, to: "2026-12-31" }), true);
});

void test("leaves the month under way out of an index, and says so", async () => {
  const { chart } = await resolved("indice");
  assert.equal(chart?.leftOut, "2026-12");
  assert.deepEqual(
    chart.places.map(({ key }) => key),
    ["2026-08", "2026-09", "2026-10", "2026-11"],
  );
});

void test("does not call the first months of a moving average unrecorded", async () => {
  const average = seriesAt(await resolved("media-movel"), 1);
  assert.deepEqual(
    average.points.map(({ absent }) => absent),
    ["blank", "blank", undefined, undefined, undefined, undefined],
  );
});

void test("tells a month nobody read from a month without records", async () => {
  const chart = chartOf("indice");
  const layer = firstLayer(chart);
  layer.result = "r1";
  layer.y = "recebido_reais";
  chart.panels.push({
    title: null,
    layers: [{ ...layer, result: "r2", ["y"]: "alunos", name: "Alunos" }],
  });
  chart.panels[0]!.layers.length = 1;
  const { chart: drawn } = await resolved("indice", { chart });
  const students = drawn?.panels[1]?.layers[0] as DrawnSeries;
  assert.equal(students.points[0]?.absent, "unread");
});

void test("refuses money and people in one panel, and keeps what came first", async () => {
  const chart = chartOf("paineis");
  const [money, people] = chart.panels;
  assert.ok(money && people);
  money.layers.push(...people.layers);
  chart.panels.length = 1;
  const answer = await resolved("paineis", { chart });
  assert.match(answer.problems.join(" "), /unidade difere/u);
  assert.equal(answer.chart?.panels[0]?.layers.length, 1);
  assert.equal(answer.chart?.dropped, 1);
});

void test("refuses a goal the person did not state", async () => {
  const answer = await resolved("meta", { messages: ["como foi a receita?"] });
  assert.match(answer.problems.join(" "), /não disse essa meta/u);
  assert.equal(answer.chart?.panels[0]?.layers.length, 1);
});

void test("marks the months that reached the goal and the best one", async () => {
  const strong = (series: DrawnSeries): unknown[] =>
    series.points.filter((point) => point.strong).map(({ x }) => x);
  assert.deepEqual(strong(seriesAt(await resolved("meta"), 0)), ["2026-07", "2026-08", "2026-10"]);
  assert.deepEqual(strong(seriesAt(await resolved("media-e-melhor-mes"), 0)), ["2026-07"]);
});

void test("does not call the month under way the worst one", async () => {
  const chart = chartOf("media-e-melhor-mes");
  firstLayer(chart).focus = "@min";
  const worst = seriesAt(await resolved("media-e-melhor-mes", { chart }), 0);
  assert.deepEqual(
    worst.points.filter((point) => point.strong).map(({ x }) => x),
    ["2026-09"],
  );
});

void test("gives the reason when a layer asks for what its result lacks", async () => {
  const reasons: [Partial<ReturnType<typeof firstLayer>>, RegExp][] = [
    [{ ["y"]: "lucro_reais" }, /coluna inexistente em r1: lucro_reais/u],
    [{ ["x"]: "recebido_reais" }, /não serve para axis=month/u],
    [{ focus: "@melhor" }, /focus aceita/u],
    [{ shift: 1.5 }, /número inteiro de meses/u],
    [{ mark: "line", stack: true }, /só empilhe/u],
    [{ name: " " }, /nome de uma linha/u],
  ];
  for (const [change, reason] of reasons) {
    const chart = chartOf("barras-e-linha");
    Object.assign(firstLayer(chart), change);
    const { problems } = await resolved("barras-e-linha", { chart });
    assert.match(problems.join(" "), reason);
  }
});

void test("refuses layers with no month in common", async () => {
  const chart = chartOf("semestres");
  const previous = chart.panels[0]?.layers[1];
  assert.ok(previous && "shift" in previous);
  previous.shift = null;
  const answer = await resolved("semestres", { chart });
  assert.equal(answer.chart, null);
  assert.match(answer.problems.join(" "), /Use shift/u);
});

void test("reads a goal from what the person wrote, even when the copy is cut short", () => {
  const said = (words: string, message: string): unknown => spokenGoal(words, [message]);
  assert.deepEqual(said("50", "quero 50 mil por mês"), { value: 50_000, kind: null });
  assert.deepEqual(said("R$ 62.500,50", "a meta é R$ 62.500,50"), {
    value: 62_500.5,
    kind: "money",
  });
  assert.deepEqual(said("90%", "meta de 90% de frequência"), { value: 90, kind: "percent" });
  assert.deepEqual(said("1,5 milhão", "queremos 1,5 milhão"), { value: 1_500_000, kind: null });
  assert.match(String(said("200 em 2027", "200 em 2027")), /único número/u);
  assert.match(String(said("40 mil", "a meta é 50 mil")), /não disse/u);
});

const months: Result = {
  name: "calcular",
  columns: [
    { name: "mes", type: "text" },
    { name: "recebido_reais", type: "number" },
  ],
  rows: [
    { mes: "2026-10", recebido_reais: 50 },
    { mes: "2026-11", recebido_reais: 70 },
    { mes: "2026-12", recebido_reais: 15 },
  ],
  filters: {},
  total: 3,
  cut: false,
};
async function meanBy(sql: string, source = months): Promise<number | null> {
  const call = { ids: ["r1"], motor: "sql", sql };
  const results = new Map([["r1", source]]);
  const result = await calculate(call, { results, engine: "ladder", groups: new Map() });
  return meanOfWholeMonths(result, {
    ["y"]: "media_reais",
    proof: { call, source },
    current: "2026-12",
  });
}

void test("takes the mean of months again without the one under way", async () => {
  assert.equal(await meanBy("SELECT AVG(recebido_reais) AS media_reais FROM r1"), 60);
  assert.equal(
    await meanBy("SELECT mes, AVG(recebido_reais) OVER () AS media_reais FROM r1 ORDER BY mes"),
    60,
  );
  const listed = {
    ...months,
    rows: [...months.rows, { mes: "2026-12", recebido_reais: 5 }],
    total: 4,
  };
  const inside = "(SELECT mes, SUM(recebido_reais) AS total_reais FROM r1 GROUP BY mes)";
  assert.equal(await meanBy(`SELECT AVG(total_reais) AS media_reais FROM ${inside}`, listed), 60);
});

void test("leaves alone a mean that is not of months, or already leaves this one out", async () => {
  const listed = { ...months, rows: [...months.rows, ...months.rows], total: 6 };
  assert.equal(await meanBy("SELECT AVG(recebido_reais) AS media_reais FROM r1", listed), null);
  assert.equal(
    await meanBy("SELECT AVG(recebido_reais) AS media_reais FROM r1 WHERE mes < '2026-12'"),
    null,
  );
  assert.equal(await meanBy("SELECT SUM(recebido_reais) / 3 AS media_reais FROM r1"), null);
});

void test("accepts a person's reading of the question and tells another one apart", () => {
  const text = (words: string): Parameters<typeof scoreOf>[1] => ({
    parts: [{ type: "text", text: words }],
    windows: [null],
  });
  const truths = [
    { name: "por pagador", accepted: true, values: [5280, 5150] },
    { name: "por aluno", accepted: false, values: [3000, 3000] },
  ];
  assert.equal(scoreOf(truths, text("R$ 5.150,00 e R$ 5.280,00"))?.reading, "por pagador");
  assert.equal(scoreOf(truths, text("cinco com R$ 3.000,00 cada"))?.accepted, false);
  const goal = [
    { name: "meta", accepted: true, values: [1, 2, 3], months: ["2026-07", "2026-08", "2026-09"] },
  ];
  assert.equal(scoreOf(goal, text("Você bateu de julho a setembro. Outubro não."))?.right, 3);
  assert.notEqual(scoreOf(goal, text("Você bateu em julho e agosto."))?.right, 3);
});

void test("tells the model only the reasons the calculation itself wrote", async () => {
  const context = { results: new Map([["r1", months]]), engine: "ladder", groups: new Map() };
  const reason = (sql: string): Promise<string> =>
    calculate({ ids: ["r1"], motor: "sql", sql }, context as Parameters<typeof calculate>[1]).then(
      () => "",
      (error: unknown) => reasonOf(error),
    );
  assert.match(await reason("SELECT lucro FROM r1"), /Coluna inexistente.*lucro/u);
  assert.ok((await reason("SELECT mes FROM r1 WHERE (")).length <= 400);
  assert.equal(
    reasonOf(new TypeError("Cannot read 'Maria' of undefined")),
    "Falha de cálculo (TypeError).",
  );
  assert.equal(reasonOf(new Error("row 12: Maria Souza")), "Falha de cálculo (Error).");
});
