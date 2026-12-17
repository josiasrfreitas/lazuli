import assert from "node:assert/strict";
import { it } from "node:test";
import type { Input } from "../../src/assistant/calculation/contract.js";
import { calculate } from "../../src/assistant/calculation/index.js";
import type { Result, Results } from "../../src/assistant/result.js";

function sources(): Results {
  const first: Result = {
    name: "lista_parcelas",
    filters: { de: "2026-01-01", ate: "2026-01-31" },
    cut: false,
    total: 2,
    columns: [
      { name: "aluno", type: "text" },
      { name: "valor_reais", type: "number" },
      { name: "parcela", type: "text" },
      { name: "data", type: "date" },
    ],
    rows: [
      { aluno: "A", valor_reais: 100, parcela: "P1", data: "2026-01-10" },
      { aluno: "B", valor_reais: 200, parcela: "P2", data: "2026-01-22" },
    ],
  };
  const second: Result = {
    name: "matches",
    filters: {},
    cut: false,
    total: 4,
    columns: [
      { name: "aluno", type: "text" },
      { name: "item", type: "number" },
    ],
    rows: ["A", "A", "A", "B"].map((aluno, index) => ({ aluno, item: index })),
  };
  return new Map([
    ["r1", first],
    ["r2", second],
  ]);
}
const join = { op: "join", right: "r2", by: ["aluno"] };

const count = { op: "group", by: [], metrics: { total: "count" } };
const project = { op: "select", columns: ["aluno", "valor_reais"] };
const groups = new Map([["GRUPO_1", new Set(["A", "B"])]]);
const engine = "steps";
function run(input: Input, results: Results): Result {
  const request = { ids: input.ids!, [engine]: input[engine]! };
  return calculate(request, { results, engine, groups });
}
for (const spec of ["avg:valor_reais", "count"]) {
  void it(engine + " rejects a duplicated " + spec, () => {
    assert.throws(
      () =>
        run(
          { ids: ["r1", "r2"], steps: [join, { op: "group", by: [], metrics: { total: spec } }] },
          sources(),
        ),
      /A junção repetiu linhas/,
    );
  });
}
void it(engine + " permits explicitly counted joined rows", () => {
  const result = run(
    {
      ids: ["r1", "r2"],
      steps: [join, { op: "group", by: [], metrics: { linhas_juncao: "count" } }],
    },
    sources(),
  );
  assert.deepEqual(result.rows, [{ linhas_juncao: 4 }]);
});
void it(engine + " detects repeated originals from a saved join", () => {
  const results = sources();
  results.set("r3", run({ ids: ["r1", "r2"], steps: [join] }, results));
  assert.throws(
    () =>
      run(
        { ids: ["r3"], steps: [{ op: "group", by: [], metrics: { total: "sum:valor_reais" } }] },
        results,
      ),
    /A junção repetiu linhas/,
  );
});
void it(engine + " refuses an excluded day after a strict date filter", () => {
  const results = sources();
  results.set(
    "r3",
    run(
      { ids: ["r1"], steps: [{ op: "filter", column: "data", test: "gt", value: "2026-01-15" }] },
      results,
    ),
  );
  assert.throws(
    () =>
      run(
        {
          ids: ["r3"],
          steps: [{ op: "filter", column: "data", test: "eq", value: "2026-01-10" }, count],
        },
        results,
      ),
    /Fora do recorte/,
  );
  assert.equal(results.get("r3")?.coverage?.[0]?.filters.de, "2026-01-16");
});
void it(engine + " uses the business date for instants and preserves civil dates", () => {
  const results = sources();
  results.get("r1")!.rows[0]!.data = "2026-02-01T01:00:00Z";
  const result = run(
    {
      ids: ["r1"],
      steps: [
        { op: "period", column: "data", unit: "month", as: "mes" },
        { op: "period", column: "data", unit: "weekday", as: "dia" },
        { op: "select", columns: ["mes", "dia"] },
      ],
    },
    results,
  );
  assert.deepEqual(result.rows, [
    { mes: "2026-01", dia: "SATURDAY" },
    { mes: "2026-01", dia: "THURSDAY" },
  ]);
});
void it(engine + " retains only matching installments after a projection", () => {
  const results = sources();
  results.set("r3", run({ ids: ["r1"], steps: [project] }, results));
  const result = run(
    { ids: ["r3"], steps: [{ op: "filter", column: "aluno", test: "eq", value: "A" }] },
    results,
  );
  assert.deepEqual(result.installments, ["P1"]);
});
void it("keeps only the group reference in coverage and diagnostics", () => {
  const results = sources();
  const result = calculate(
    {
      ids: ["r1"],
      steps: [{ op: "filter", column: "aluno", test: "eq", value: "GRUPO_1" }, count],
    },
    { results, engine: "steps", groups },
  );
  assert.equal(result.coverage?.[0]?.filters.aluno, "GRUPO_1");
});
void it("rejects oversized step input without truncation", () => {
  const results = sources();
  results.get("r1")!.rows = Array.from({ length: 30001 }, () => ({ aluno: "A" }));
  assert.throws(
    () => calculate({ ids: ["r1"], steps: [count] }, { results, engine: "steps" }),
    /limite/,
  );
});

void it("does not expand a saved group in a later scope error", () => {
  const results = sources();
  const saved = calculate(
    { ids: ["r1"], steps: [{ op: "filter", column: "aluno", test: "eq", value: "GRUPO_1" }] },
    { results, engine: "steps", groups },
  );
  results.set("r3", saved);
  assert.throws(
    () =>
      calculate(
        { ids: ["r3"], steps: [{ op: "filter", column: "aluno", test: "eq", value: "C" }] },
        { results, engine: "steps", groups },
      ),
    /GRUPO_1/,
  );
});

void it("narrows an exclusive upper bound to the previous civil day", () => {
  const results = sources();
  const result = calculate(
    { ids: ["r1"], steps: [{ op: "filter", column: "data", test: "lt", value: "2026-01-11" }] },
    { results, engine: "steps" },
  );
  assert.equal(result.coverage?.[0]?.filters.ate, "2026-01-10");
});
for (const spec of ["avg:valor_reais", "sum:valor_reais", "count"]) {
  void it("refuses " + spec + " after reopening a saved join", () => {
    const results = sources();
    results.set("r3", run({ ids: ["r1", "r2"], steps: [join] }, results));
    const saved = JSON.stringify([...results]);
    const reopened: Results = new Map(JSON.parse(saved) as [string, Result][]);
    reopened.set("r4", run({ ids: ["r3"], steps: [project] }, reopened));
    assert.throws(
      () =>
        run({ ids: ["r4"], steps: [{ op: "group", by: [], metrics: { total: spec } }] }, reopened),
      /identidade/,
    );
    assert.equal(reopened.get("r4")?.joined, true);
  });
}
void it("clears the join marker after a checked aggregate", () => {
  const result = run(
    {
      ids: ["r1", "r2"],
      steps: [
        join,
        { op: "filter", column: "item", test: "eq", value: 0 },
        { op: "group", by: [], metrics: { total: "sum:valor_reais" } },
      ],
    },
    sources(),
  );
  assert.equal(result.joined, undefined);
  assert.equal(result.rows.length, 1);
});
