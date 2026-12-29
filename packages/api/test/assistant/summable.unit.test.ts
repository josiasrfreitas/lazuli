import assert from "node:assert/strict";
import { test } from "node:test";
import type { AnswerPart, ChartStyle, TableStyle } from "../../src/assistant/answer.js";
import type { Input } from "../../src/assistant/calculation/contract.js";
import { calculate } from "../../src/assistant/calculation/index.js";
import { decode, type Decoded } from "../../src/assistant/parts.js";
import type { Result, Row } from "../../src/assistant/result.js";

/* What may be added up, and so drawn as parts of one whole: by the column's lineage, never its name. */

type Engine = "steps" | "sql";
const plain: ChartStyle = {
  sort: "as-given",
  top: null,
  labels: "none",
  legend: "auto",
  highlight: [],
  reference: null,
  palette: "categorical",
  subtitle: null,
};
const tableStyle: TableStyle = {
  sort: null,
  rows: null,
  totals: [],
  bars: [],
  emphasis: null,
  groupBy: null,
  density: "normal",
};
const installments: Result = {
  name: "lista_parcelas",
  rows: [
    ["A", "Adultos", "PIX", 100],
    ["A", "Adultos", "Cartão", 60],
    ["B", "Adolescentes", "PIX", 40],
    ["C", "Crianças", "Boleto", 20],
  ].map(([aluno, faixa, metodo, valor_reais]) => ({
    aluno: aluno!,
    faixa: faixa!,
    metodo: metodo!,
    valor_reais: valor_reais!,
    nota: 8,
    situacao: aluno === "C" ? "PAID" : "OVERDUE",
  })),
  columns: [
    { name: "aluno", type: "text" },
    { name: "faixa", type: "text" },
    { name: "metodo", type: "text" },
    { name: "situacao", type: "text" },
    { name: "valor_reais", type: "number", unit: "reais" },
    { name: "nota", type: "number" },
  ],
  measures: { nota: "points" },
  total: 4,
  filters: {},
  cut: false,
};
function run(query: string | object[], source = installments): Promise<Result> {
  const engine: Engine = typeof query === "string" ? "sql" : "steps";
  const input = { ids: ["r1"], [engine]: query } as Input;
  return calculate(input, { engine, results: new Map([["r1", source]]) });
}
function read(piece: object, results: Record<string, Result>): Promise<Decoded> {
  const conversation = {
    result: (id: string) => Promise.resolve(results[id]!),
    deliver: (text: string) => Promise.resolve({ text, unknown: [] }),
  };
  const parts = [{ type: "text", text: "Resumo" }, piece];
  return decode(JSON.stringify({ parts }), { conversation, results: new Map() });
}
type Axes = { by: string; measure: string };
function chart({ by, measure }: Axes, given: object = {}): object {
  return {
    type: "chart",
    result: "r1",
    title: "Resumo",
    ["x"]: by,
    ["y"]: measure,
    form: "ring",
    extra: [],
    split: null,
    width: "full",
    style: null,
    ...given,
  };
}
async function drawn(piece: object, result: Result): Promise<AnswerPart> {
  const decoded = await read(piece, { r1: result });
  assert.deepEqual(decoded.problems, []);
  return decoded.answer[1]!;
}
async function refused(piece: object, results: Record<string, Result>): Promise<string> {
  const decoded = await read(piece, results);
  assert.equal(decoded.answer[1], null);
  return decoded.problems[0]!;
}
const perGroup = (metrics: object, by = "metodo"): object => ({ op: "group", by: [by], metrics });
const byMethod = perGroup({ total: "sum:valor_reais" });
const method = { by: "metodo", measure: "total_reais" };

for (const [engine, query, measure = "total_reais"] of [
  ["steps", [byMethod, { op: "sort", column: "total", direction: "desc", limit: 2 }]],
  [
    "sql",
    "SELECT metodo, SUM(valor_reais) AS total FROM r1 GROUP BY metodo ORDER BY total DESC LIMIT 2",
  ],
  [
    "nested sql",
    "SELECT metodo, SUM(valor_reais) AS total FROM (SELECT * FROM r1 LIMIT 3) GROUP BY metodo",
  ],
] as const) {
  void test("a " + engine + " limit leaves no whole to total, average or share", async () => {
    const top = await run(query as string | object[]);
    const table = {
      type: "table",
      result: "r1",
      title: "Resumo",
      width: "full",
      columns: ["metodo", measure],
      style: { ...tableStyle, totals: [measure] },
    };
    const axes = { by: "metodo", measure };
    const bars = { form: "bar", style: { ...plain, reference: "mean" } };
    const shares = { form: "bar", style: { ...plain, labels: "percent" } };
    for (const piece of [table, chart(axes), chart(axes, bars), chart(axes, shares)])
      assert.match(await refused(piece, { r1: top }), /recorte/u);
    // The ranking itself is still worth drawing, and says nothing of a whole.
    const ranking = await drawn(chart(axes, { form: "bar" }), top);
    assert.equal(ranking.type === "chart" && ranking.measureTotals, undefined);
  });
}

void test("refuses to add up averages whose category comes more than once", async () => {
  const averages = await run([{ ...perGroup({ media: "avg:nota" }), by: ["metodo", "aluno"] }]);
  const top = chart(
    { by: "metodo", measure: "media" },
    { form: "bar", style: { ...plain, top: 3 } },
  );
  const twice = await run([{ op: "sort", column: "metodo" }], {
    ...averages,
    rows: ["A", "A", "B", "B"].map((metodo) => ({ metodo, aluno: "A", media: 80 })),
  });
  assert.match(await refused(top, { r1: averages }), /aditivas/u);
  const two = { ...top, style: { ...plain, top: 2 } };
  assert.match(await refused(two, { r1: twice }), /aditivas/u);
});

void test("draws averages and rates as bars, never as the parts of a whole", async () => {
  const rates = await run([
    perGroup({ nota: "avg:nota", parcelas: "count", alunos: "distinct:aluno" }),
    { op: "share", column: "alunos", base: "parcelas", as: "taxa" },
  ]);
  for (const measure of ["nota", "taxa"])
    for (const given of [
      { form: "ring" },
      { form: "pie" },
      { form: "stacked", extra: ["parcelas"] },
      { form: "bar", style: { ...plain, labels: "both" } },
    ]) {
      if (measure === "taxa" && given.form !== "ring" && given.form !== "pie") continue;
      const reason = await refused(chart({ by: "metodo", measure }, given), { r1: rates });
      assert.match(reason, /aditivas/u);
      assert.match(reason, /barras/u);
    }
  await drawn(chart({ by: "metodo", measure: "nota" }, { form: "bar" }), rates);
});

void test("refuses full bars made of rates with denominators of their own", async () => {
  const rates: Result = {
    ...installments,
    name: "calcular",
    columns: [
      { name: "turma", type: "text" },
      { name: "taxa", type: "number", unit: "%" },
      { name: "grupo", type: "text" },
    ],
    rows: [80, 60].map((taxa, index) => ({ turma: "Todas", grupo: "T" + String(index), taxa })),
    total: 2,
  };
  const full = chart({ by: "turma", measure: "taxa" }, { form: "stacked-100", split: "grupo" });
  assert.match(await refused(full, { r1: rates }), /aditivas/u);
});

const single = (row: Row, columns: Result["columns"]): Result => ({
  ...installments,
  name: "calcular",
  measures: {},
  rows: [row],
  columns,
  total: 1,
});
function compared(left: string, right: string): object {
  const compare = { result: "r2", column: right, label: "Depois" };
  const items = [{ result: "r1", column: left, label: "Antes", compare }];
  return { type: "numbers", width: "full", items };
}
void test("compares only numbers proven to measure the same thing", async () => {
  const undeclared = single({ receita: 500, alunos: 20 }, [
    { name: "receita", type: "number" },
    { name: "alunos", type: "number" },
  ]);
  const both = { r1: undeclared, r2: undeclared };
  assert.match(await refused(compared("receita", "alunos"), both), /mesma unidade/u);
  const everything = (metrics: object): Promise<Result> => run([{ op: "group", by: [], metrics }]);
  const before = await everything({ alunos: "distinct:aluno", media: "avg:nota" });
  const after = await run("SELECT COUNT(*) AS parcelas, AVG(nota) AS media FROM r1");
  // The model is told only of money and percentages, as before.
  assert.ok(before.columns.every(({ unit }) => unit === undefined));
  for (const [left, right] of [
    ["alunos", "parcelas"],
    ["media", "media"],
  ] as const) {
    const decoded = await read(compared(left, right), { r1: before, r2: after });
    assert.deepEqual(decoded.problems, []);
  }
  const mixed = await refused(compared("alunos", "media"), { r1: before, r2: after });
  assert.match(mixed, /mesma unidade/u);
});

const overdue = { op: "filter", column: "situacao", test: "ne", value: "PAID" };
const ages = { by: "faixa", measure: "qtd" };
const shown = { style: { ...plain, labels: "percent" } };
for (const [name, query, axes] of [
  ["revenue by method", [byMethod], method],
  ["counted installments", [perGroup({ qtd: "count" }, "faixa")], ages],
  ["overdue people", [overdue, perGroup({ qtd: "distinct:aluno" }, "faixa")], ages],
  [
    "shares of a sum",
    [perGroup({ qtd: "count" }, "faixa"), { op: "share", column: "qtd", as: "pct" }],
    { by: "faixa", measure: "pct" },
  ],
  [
    "grouped SQL",
    "SELECT metodo, SUM(valor_reais) AS total FROM r1 GROUP BY metodo ORDER BY 2 DESC",
    method,
  ],
  [
    "SQL with parentheses to spare",
    "SELECT metodo, (SUM((r1.valor_reais))) AS total, ((COUNT( * ))) qtd FROM r1 GROUP BY metodo",
    method,
  ],
  [
    "SQL with a condition",
    "SELECT faixa, SUM(CASE WHEN situacao='PAID' THEN 0 ELSE valor_reais END) AS qtd, COUNT(*) AS q FROM r1 GROUP BY faixa HAVING qtd>0",
    { by: "faixa", measure: "q" },
  ],
] as [string, string | object[], Axes][]) {
  void test("still draws a ring with percentages of " + name, async () => {
    const data = await run(query);
    const piece = await drawn(chart(axes, shown), data);
    assert.equal(
      piece.type === "chart" && piece.measureTotals?.[axes.measure],
      data.rows.reduce((sum, row) => sum + Number(row[axes.measure]), 0),
    );
  });
}

for (const [name, query] of [
  ["overlapping people", [perGroup({ qtd: "distinct:aluno" })]],
  [
    "overlapping people in SQL",
    "SELECT metodo, COUNT(DISTINCT aluno) AS qtd FROM r1 GROUP BY metodo",
  ],
  [
    "sums of averages",
    [
      { ...perGroup({ media: "avg:nota" }), by: ["metodo", "aluno"] },
      perGroup({ qtd: "sum:media" }),
    ],
  ],
  [
    "sums of averages in SQL",
    "SELECT metodo, SUM(media) AS qtd FROM (SELECT metodo, aluno, AVG(valor_reais) AS media FROM r1 GROUP BY metodo, aluno) GROUP BY metodo",
  ],
  [
    "an average under the name of a sum",
    "SELECT metodo, SUM(valor_reais) AS qtd FROM (SELECT metodo, AVG(valor_reais) AS valor_reais FROM r1 GROUP BY metodo) GROUP BY metodo",
  ],
  [
    "distinct people, even when they do not overlap,",
    "SELECT faixa AS metodo, COUNT(DISTINCT aluno) AS qtd FROM r1 GROUP BY faixa",
  ],
  [
    "a rate written after a FILTER",
    "SELECT metodo, COUNT(*) FILTER (WHERE situacao='PAID') * 100.0 / (COUNT(*)) AS qtd FROM r1 GROUP BY metodo",
  ],
  ["a rounded sum", "SELECT metodo, ROUND(SUM(valor_reais), 2) AS qtd FROM r1 GROUP BY metodo"],
  [
    "a sum out of a WITH",
    "WITH t AS (SELECT metodo, COUNT(*) AS qtd FROM r1 GROUP BY metodo) SELECT metodo, qtd FROM t",
  ],
  [
    "rows without their repetitions",
    "SELECT DISTINCT metodo, valor_reais FROM r1 WHERE faixa<>'Adolescentes'",
  ],
  ["a ratio of sums", "SELECT metodo, SUM(valor_reais)/COUNT(*) AS qtd FROM r1 GROUP BY metodo"],
  [
    "a union",
    "SELECT metodo, COUNT(*) AS qtd FROM r1 GROUP BY metodo UNION ALL SELECT 'Todos', AVG(nota) FROM r1",
  ],
] as [string, string | object[]][]) {
  void test("finds no proof of a sum in " + name, async () => {
    const data = await run(query);
    const measure = data.columns.find(({ type }) => type === "number")!.name;
    assert.match(await refused(chart({ by: "metodo", measure }), { r1: data }), /aditivas/u);
  });
}

void test("divides counts and money read straight from a list", async () => {
  const classes: Result = {
    ...installments,
    name: "lista_turmas",
    columns: [
      { name: "turma", type: "text" },
      { name: "alunos", type: "number" },
      { name: "preco_reais", type: "number", unit: "reais" },
    ],
    measures: { alunos: "people" },
    rows: [
      { turma: "A", alunos: 3, preco_reais: 10 },
      { turma: "B", alunos: 1, preco_reais: 30 },
    ],
    total: 2,
  };
  for (const [measure, total] of [
    ["alunos", 4],
    ["preco_reais", 40],
  ] as const) {
    const piece = await drawn(chart({ by: "turma", measure }), classes);
    assert.deepEqual(piece.type === "chart" && piece.measureTotals, { [measure]: total });
  }
});

void test("opens a ring from before lineage was kept as it was answered", async () => {
  const old = { ...(await run([perGroup({ media: "avg:nota" })])) };
  const conversation = {
    result: () => Promise.resolve(old),
    deliver: (text: string) => Promise.resolve({ text, unknown: [] }),
  };
  const raw = JSON.stringify({ parts: [chart({ by: "metodo", measure: "media" })] });
  const opened = await decode(raw, { conversation, results: new Map(), stored: true });
  assert.deepEqual(opened.problems, []);
});

void test("knows a unit only from the whole expression, through every query it passes", async () => {
  const units = async (sql: string): Promise<(string | undefined)[]> => {
    const { columns, measures } = await run(sql);
    return columns.map(({ name, unit }) => unit ?? measures?.[name]);
  };
  for (const [sql, unit] of [
    ["SELECT SUM(valor_reais)/COUNT(*) AS ticket FROM r1", undefined],
    ["SELECT 2 * COUNT(*) AS ticket FROM r1", undefined],
    ["SELECT (AVG((valor_reais))) AS ticket FROM r1", "reais"],
    ["SELECT COUNT(DISTINCT aluno) ticket FROM r1", "count"],
    ["WITH t AS (SELECT SUM(valor_reais) AS v FROM r1) SELECT v AS ticket FROM t", "reais"],
    [
      "WITH t AS (SELECT SUM(valor_reais)/COUNT(*) AS v FROM r1) SELECT v AS ticket FROM t",
      undefined,
    ],
    [
      "SELECT SUM(valor_reais) AS ticket FROM r1 UNION ALL SELECT MAX(valor_reais) FROM r1",
      "reais",
    ],
    ["SELECT SUM(valor_reais) AS ticket FROM r1 UNION ALL SELECT COUNT(*) FROM r1", undefined],
    ["SELECT SUM(valor_reais) AS ticket FROM r1 UNION ALL SELECT 7", undefined],
  ] as const)
    assert.deepEqual(await units(sql), [unit], sql);
  const ticket = await run("SELECT SUM(valor_reais)/COUNT(*) AS ticket FROM r1");
  const people = await run("SELECT COUNT(*) AS alunos FROM r1");
  const reason = await refused(compared("ticket", "alunos"), { r1: ticket, r2: people });
  assert.match(reason, /mesma unidade/u);
});

void test("gives shares only to one measure divided by a split", async () => {
  const shares = await run([
    perGroup({ receita: "sum:valor_reais", parcelas: "count" }),
    { op: "share", column: "receita", as: "da_receita" },
    { op: "share", column: "parcelas", as: "das_parcelas" },
  ]);
  const both = { by: "metodo", measure: "da_receita" };
  const full = chart(both, { form: "stacked-100", extra: ["das_parcelas"] });
  assert.match(
    await refused(full, { r1: shares }),
    /uma só medida dividida|uma só medida por split/u,
  );
  const grouped = await run([
    { op: "group", by: ["metodo", "faixa"], metrics: { receita: "sum:valor_reais" } },
  ]);
  const divided = { form: "stacked-100", split: "faixa" };
  await drawn(chart({ by: "metodo", measure: "receita_reais" }, divided), grouped);
});

/** Two of the four seats are taken: each column adds up, and the second is inside the first. */
const seats: Result = {
  ...installments,
  name: "lista_turmas",
  columns: [
    { name: "turma", type: "text" },
    { name: "dia", type: "text" },
    { name: "vagas", type: "number" },
    { name: "ocupadas", type: "number" },
  ],
  measures: { vagas: "seats", ocupadas: "people" },
  rows: [
    { turma: "A", dia: "Segunda", vagas: 4, ocupadas: 2 },
    { turma: "B", dia: "Terça", vagas: 4, ocupadas: 1 },
  ],
  total: 2,
};
const occupied = { by: "turma", measure: "ocupadas" };

void test("never divides taken seats by the seats plus the taken ones", async () => {
  const summed = await run(
    "SELECT turma, SUM(ocupadas) AS ocupadas, SUM(vagas) AS vagas FROM r1 GROUP BY turma",
    seats,
  );
  assert.deepEqual(summed.additive, ["ocupadas", "vagas"]);
  const full = chart(occupied, { form: "stacked-100", extra: ["vagas"] });
  for (const r1 of [seats, summed])
    assert.match(await refused(full, { r1 }), /uma só medida por split/u);
  // Side by side, the same two measures tell the truth.
  const bars = await drawn(chart(occupied, { form: "bar", extra: ["vagas"] }), seats);
  assert.equal(bars.type === "chart" && bars.form, "bar");
});

void test("finds no whole in overlapping measures turned into the values of a split", async () => {
  const arms =
    "SELECT turma, 'Vagas' AS tipo, vagas FROM r1 UNION ALL SELECT turma, 'Ocupadas', ocupadas FROM r1";
  const by = { by: "turma", measure: "vagas" };
  const full = chart(by, { form: "stacked-100", split: "tipo" });
  const again = "SELECT turma, tipo, SUM(vagas) AS vagas FROM (" + arms + ") GROUP BY turma, tipo";
  for (const query of [arms, again])
    assert.match(await refused(full, { r1: await run(query, seats) }), /aditivas/u);
  const regrouped = await run(
    [{ op: "group", by: ["turma", "tipo"], metrics: { vagas: "sum:vagas" } }],
    await run(arms, seats),
  );
  assert.match(await refused(full, { r1: regrouped }), /aditivas/u);
});

void test("piles up only what adds up, and still opens the piles answered before", async () => {
  const averages = await run([{ ...perGroup({ media: "avg:nota" }), by: ["metodo", "faixa"] }]);
  const piled = chart({ by: "metodo", measure: "media" }, { form: "stacked", split: "faixa" });
  assert.match(await refused(piled, { r1: averages }), /aditivas/u);
  const conversation = {
    result: () => Promise.resolve(averages),
    deliver: (text: string) => Promise.resolve({ text, unknown: [] }),
  };
  const raw = JSON.stringify({ parts: [piled] });
  const opened = await decode(raw, { conversation, results: new Map(), stored: true });
  assert.deepEqual(opened.problems, []);
  const [piece] = opened.answer;
  assert.equal(piece?.type === "chart" && piece.measureTotals, undefined);
});
