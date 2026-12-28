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
