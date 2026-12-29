import assert from "node:assert/strict";
import { it } from "node:test";
import { normalizeSteps } from "../../src/assistant/calculation/shorthand.js";
import { calculate } from "../../src/assistant/calculation/index.js";
import type { Result, Results } from "../../src/assistant/result.js";

function month(data: string, values: number[]): Result {
  return {
    name: "lista_parcelas",
    filters: { de: data, ate: data },
    cut: false,
    total: values.length,
    columns: [
      { name: "data", type: "date" },
      { name: "aluno", type: "text" },
      { name: "pago", type: "boolean" },
      { name: "hora", type: "text" },
      { name: "valor_reais", type: "number" },
    ],
    rows: values.map((value, index) => ({
      data,
      aluno: "ALUNO_1",
      pago: index === 0,
      hora: index === 0 ? "10:15" : "08:45",
      valor_reais: value,
    })),
  };
}
function reads(): Results {
  return new Map([
    ["r1", month("2025-01-02", [20, 40])],
    ["r2", month("2025-03-02", [120])],
  ]);
}
function run(results: Results, steps: object[]): Promise<Result> {
  return calculate(
    { ids: [...results.keys()], steps: JSON.stringify(steps), motor: "steps" },
    { engine: "ladder", results },
  );
}
void it("combines disjoint periods before averaging and keeps coverage, units and flag counts", async () => {
  const result = await run(reads(), [
    {
      op: "group",
      metrics: {
        amount: "count",
        paid: "sum:pago",
        sum: "sum:valor_reais",
        mean: "avg:valor_reais",
        start: "min:hora",
        end: "max:data",
      },
    },
    { op: "compute", column: "average", expression: "sum / amount" },
    { op: "derive", column: "pct", expression: "100.0 * paid / amount" },
    { op: "derive", column: "remaining", expression: "amount - 1" },
  ]);
  assert.deepEqual(result.rows, [
    {
      amount: 3,
      paid: 2,
      sum_reais: 180,
      mean_reais: 60,
      start: "08:45",
      end: "2025-03-02",
      average_reais: 60,
      pct: 66.6666666667,
      remaining: 2,
    },
  ]);
  assert.deepEqual(
    result.coverage?.map((scope) => scope.id),
    ["r1", "r2"],
  );
  assert.ok(!result.additive?.includes("average_reais"));
});
void it("does not infer unions for overlap, different filters, derived rows or unproved dates", async () => {
  const results = reads();
  const second = results.get("r2")!;
  for (const patch of [
    { filters: { ...second.filters, de: "2025-01-02" } },
    { filters: { ...second.filters, tipo: "other" } },
    { partial: true as const },
    { name: "calcular" },
    { rows: [{ data: "2024-12-02" }] },
  ]) {
    results.set("r2", { ...second, ...patch });
    await assert.rejects(
      run(results, [{ op: "group", metrics: { total: "count" } }]),
      /Resultados fora do cálculo/u,
    );
  }
});
void it("lowers qualified independent metrics, null tests and boolean conditional counts", async () => {
  const result = await run(reads(), [
    { op: "group", metrics: { first: "sum:r1.valor_reais", second: "sum:r2.valor_reais" } },
  ]);
  assert.deepEqual(result.rows, [{ first_reais: 60, second_reais: 120 }]);
  const results = reads();
  results.get("r1")!.rows[0]!.hora = null;
  const filtered = await run(results, [
    { op: "filter", column: "hora", test: "notnull" },
    { op: "group", metrics: { amount: "count_if:pago=false" } },
  ]);
  assert.deepEqual(filtered.rows, [{ amount: 1 }]);
});
void it("checks right-side filter coverage and still refuses duplicated flags", async () => {
  const results = reads();
  const join = { op: "join", right: "r2", by: ["aluno"] };
  await assert.rejects(
    run(results, [join, { op: "filter", column: "data_right", test: "eq", value: "2025-01-02" }]),
    /Fora do recorte/u,
  );
  await assert.rejects(
    run(results, [join, { op: "group", metrics: { amount: "sum:r2_pago" } }]),
    /repetiu/u,
  );
});
void it("rejects free-form expressions, ignored fields and currency rescaling", async () => {
  for (const expression of ["valor_reais / 100", "valor_reais - 1 + 2", "eval()"]) {
    await assert.rejects(
      run(reads(), [{ op: "compute", expression, column: "amount" }]),
      /avg:coluna/u,
    );
  }
  await assert.rejects(
    run(reads(), [{ op: "group", filters: [], metrics: { amount: "count_if:pago=true" } }]),
    /Campos não aceitos/u,
  );
});
void it("accepts annotated SQL identifiers and concatenation without rewriting literal text", async () => {
  const result = await calculate(
    {
      ids: ["r1"],
      sql: `SELECT COUNT(DISTINCT a."aluno:nome" || '/' || hora) AS amount, '"aluno:nome"' AS literal FROM r1 a`,
    },
    { engine: "sql", results: reads() },
  );
  assert.deepEqual(result.rows, [{ amount: 2, literal: '"aluno:nome"' }]);
});
void it("keeps a later column whose own name ends like the right side of a join", () => {
  const tables = [...reads().values()];
  const own = { op: "filter", column: "valor_reais_right", test: "gt", value: 1 };
  const join = { op: "join", right: tables[1]!.name, by: ["aluno"] };
  const group = { op: "group", by: ["aluno"], metrics: { valor_reais_right: "count" } };
  assert.deepEqual(normalizeSteps([join, group, own], tables).at(-1), own);
  const [, direct] = normalizeSteps([join, own], tables) as { column: string }[];
  assert.equal(direct?.column, tables[1]!.name + "_valor_reais");
});

function table(name: string, rows: Result["rows"]): Result {
  const columns = Object.entries(rows[0] ?? {}).map(([column, value]) => ({
    name: column,
    type: typeof value === "number" ? ("number" as const) : ("text" as const),
  }));
  return { name, filters: {}, cut: false, total: rows.length, columns, rows };
}
function classes(): Results {
  return new Map([
    [
      "r1",
      table("lista_aulas", [
        { turma: "T1", situacao: "dada", aulas: 1 },
        { turma: "T2", situacao: "dada", aulas: 2 },
        { turma: "T2", situacao: "cancelada", aulas: 4 },
      ]),
    ],
    [
      "r2",
      table("lista_turmas", [
        { turma: "T1", situacao: "aberta", semestre: "2026.2" },
        { turma: "T2", situacao: "fechada", semestre: "2026.2" },
      ]),
    ],
  ]);
}
const cross = { op: "join", right: "r2", by: ["turma"] };
void it("reads a column named after the list it came from, on either side of a join", async () => {
  const result = await run(classes(), [
    cross,
    { op: "filter", column: "r1_situacao", test: "eq", value: "dada" },
    { op: "filter", column: "r2_semestre", test: "eq", value: "2026.2" },
    { op: "group", by: ["r1_situacao", "r2_turma"], metrics: { total: "sum:r1_aulas" } },
    { op: "sort", column: "r2_turma", direction: "desc" },
  ]);
  assert.deepEqual(result.rows, [
    { situacao: "dada", turma: "T2", total: 2 },
    { situacao: "dada", turma: "T1", total: 1 },
  ]);
  const right = await run(classes(), [
    cross,
    { op: "filter", column: "r2_situacao", test: "eq", value: "fechada" },
    { op: "group", by: [], metrics: { total: "sum:aulas" } },
  ]);
  assert.deepEqual(right.rows, [{ total: 6 }]);
});
void it("keeps the right-side shorthand after a sort", async () => {
  const result = await run(classes(), [
    cross,
    { op: "sort", column: "turma" },
    { op: "filter", column: "situacao_right", test: "eq", value: "aberta" },
    { op: "group", by: [], metrics: { linhas: "count" } },
  ]);
  assert.deepEqual(result.rows, [{ linhas: 1 }]);
});
function people(name: string, rows: Result["rows"]): Result {
  return {
    name,
    filters: {},
    cut: false,
    total: rows.length,
    columns: [
      { name: "turma", type: "text" },
      { name: "aluno", type: "text" },
    ],
    rows,
  };
}
void it("keeps the side said in a filter by a group of people", async () => {
  const results: Results = new Map([
    ["r1", people("esquerda", [{ turma: "A", aluno: "ALUNO_1" }])],
    ["r2", people("direita", [{ turma: "A", aluno: "ALUNO_2" }])],
  ]);
  const filtered = (column: string): Promise<Result> =>
    calculate(
      {
        ids: ["r1", "r2"],
        steps: JSON.stringify([
          { op: "join", right: "r2", by: ["turma"] },
          { op: "filter", column, test: "eq", value: "GRUPO_1" },
          { op: "group", by: [], metrics: { linhas: "count" } },
        ]),
        motor: "steps",
      },
      { engine: "ladder", results, groups: new Map([["GRUPO_1", new Set(["ALUNO_1"])]]) },
    );
  const left = await filtered("r1_aluno");
  assert.deepEqual(left.rows, [{ linhas: 1 }]);
  await assert.rejects(filtered("aluno"), /r2_aluno.*r1_aluno/u);
});
void it("still asks which side a repeated column is when nothing says it", async () => {
  await assert.rejects(
    run(classes(), [cross, { op: "filter", column: "situacao", test: "eq", value: "dada" }]),
    /r2_situacao.*r1_situacao/u,
  );
  // A source said in one step answers for that step only.
  await assert.rejects(
    run(classes(), [
      cross,
      { op: "filter", column: "situacao", test: "eq", value: "aberta" },
      { op: "sort", column: "r1_situacao" },
    ]),
    /r2_situacao.*r1_situacao/u,
  );
  // After the group the source's own column is gone: the name cannot mean the new metric.
  await assert.rejects(
    run(classes(), [
      cross,
      { op: "group", by: ["turma"], metrics: { aulas: "count" } },
      { op: "sort", column: "r1_aulas" },
    ]),
    /Use colunas/u,
  );
});
void it("takes totals without a source, and one-row results as the number they hold", async () => {
  const one = new Map([["r1", classes().get("r1")!]]);
  const total = await run(one, [
    { op: "filter", column: "turma", test: "eq", value: "T2" },
    { op: "totals", metrics: { soma: "sum:aulas", linhas: "count" } },
  ]);
  assert.deepEqual(total.rows, [{ soma: 6, linhas: 2 }]);
  const months = new Map([
    ["r1", table("calcular", [{ contratos: 16 }])],
    ["r2", table("calcular", [{ contratos: 44 }])],
  ]);
  const difference = await run(months, [
    { op: "totals", metrics: { abril: "r1:contratos", maio: "r2:contratos" } },
    { op: "formula", name: "diferenca", expression: "maio - abril" },
  ]);
  assert.deepEqual(difference.rows, [{ abril: 16, maio: 44, diferenca: 28 }]);
  await assert.rejects(
    run(classes(), [{ op: "totals", metrics: { dadas: "r1:aulas", turmas: "r2:count" } }]),
    /Passo 1/u,
  );
});
