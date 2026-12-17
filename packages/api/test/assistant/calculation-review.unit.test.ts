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
const relation = " FROM r1 JOIN r2 ON r1.aluno=r2.aluno";
const count = { op: "group", by: [], metrics: { total: "count" } };
const project = { op: "select", columns: ["aluno", "valor_reais"] };
const groups = new Map([["GRUPO_1", new Set(["A", "B"])]]);
for (const [engine, saturday, thursday] of [
  ["steps", "SATURDAY", "THURSDAY"],
  ["sql", "6", "4"],
] as const) {
  function run(input: Input, results: Results): Promise<Result> {
    const request = { ids: input.ids!, [engine]: input[engine]! };
    return calculate(request, { results, engine, groups });
  }
  for (const [spec, expression] of [
    ["avg:valor_reais", "AVG(valor_reais)"],
    ["sum:valor_reais", "SUM(valor_reais)"],
    ["count", "COUNT(*)"],
  ] as const) {
    void it(engine + " refuses " + spec + " after reopening a saved join", async () => {
      const results = sources();
      results.set(
        "r3",
        await run(
          {
            ids: ["r1", "r2"],
            steps: [join],
            sql: "SELECT r1.aluno,r1.valor_reais,r2.item" + relation,
          },
          results,
        ),
      );
      const saved = JSON.stringify([...results]);
      const reopened: Results = new Map(JSON.parse(saved) as [string, Result][]);
      reopened.set(
        "r4",
        await run(
          { ids: ["r3"], steps: [project], sql: "SELECT aluno,valor_reais FROM r3" },
          reopened,
        ),
      );
      await assert.rejects(
        run(
          {
            ids: ["r4"],
            steps: [{ op: "group", by: [], metrics: { total: spec } }],
            sql: "SELECT " + expression + " AS total FROM r4",
          },
          reopened,
        ),
        /identidade/,
      );
      assert.equal(reopened.get("r4")?.joined, true);
    });
  }
  void it(engine + " clears the join marker after a checked aggregate", async () => {
    const result = await run(
      {
        ids: ["r1", "r2"],
        steps: [
          join,
          { op: "filter", column: "item", test: "eq", value: 0 },
          { op: "group", by: [], metrics: { total: "sum:valor_reais" } },
        ],
        sql: "SELECT SUM(r1.valor_reais) AS total" + relation + " WHERE item=0",
      },
      sources(),
    );
    assert.equal(result.joined, undefined);
    assert.equal(result.rows.length, 1);
  });
  for (const [spec, sql] of [
    ["avg:valor_reais", "AVG(r1.valor_reais)"],
    ["count", "COUNT(*)"],
  ] as const) {
    void it(engine + " rejects a duplicated " + spec, async () => {
      await assert.rejects(
        run(
          {
            ids: ["r1", "r2"],
            steps: [join, { op: "group", by: [], metrics: { total: spec } }],
            sql: "SELECT " + sql + " AS total" + relation,
          },
          sources(),
        ),
        /A junção repetiu linhas/,
      );
    });
  }
  void it(engine + " permits explicitly counted joined rows", async () => {
    const result = await run(
      {
        ids: ["r1", "r2"],
        steps: [join, { op: "group", by: [], metrics: { linhas_juncao: "count" } }],
        sql: "SELECT COUNT(*) AS linhas_juncao" + relation,
      },
      sources(),
    );
    assert.deepEqual(result.rows, [{ linhas_juncao: 4 }]);
  });
  void it(engine + " detects repeated originals from a saved join", async () => {
    const results = sources();
    results.set(
      "r3",
      await run(
        {
          ids: ["r1", "r2"],
          steps: [join],
          sql: "SELECT r1.aluno,r1.valor_reais,r2.item" + relation,
        },
        results,
      ),
    );
    await assert.rejects(
      run(
        {
          ids: ["r3"],
          steps: [{ op: "group", by: [], metrics: { total: "sum:valor_reais" } }],
          sql: "SELECT SUM(valor_reais) AS total FROM r3",
        },
        results,
      ),
      /A junção repetiu linhas/,
    );
  });
  void it(engine + " refuses an excluded day after a strict date filter", async () => {
    const results = sources();
    results.set(
      "r3",
      await run(
        {
          ids: ["r1"],
          steps: [{ op: "filter", column: "data", test: "gt", value: "2026-01-15" }],
          sql: "SELECT * FROM r1 WHERE data > '2026-01-15'",
        },
        results,
      ),
    );
    await assert.rejects(
      run(
        {
          ids: ["r3"],
          steps: [{ op: "filter", column: "data", test: "eq", value: "2026-01-10" }, count],
          sql: "SELECT COUNT(*) AS total FROM r3 WHERE data='2026-01-10'",
        },
        results,
      ),
      /Fora do recorte/,
    );
    assert.equal(results.get("r3")?.coverage?.[0]?.filters.de, "2026-01-16");
  });
  void it(engine + " uses the business date for instants and preserves civil dates", async () => {
    const results = sources();
    results.get("r1")!.rows[0]!.data = "2026-02-01T01:00:00Z";
    const result = await run(
      {
        ids: ["r1"],
        steps: [
          { op: "period", column: "data", unit: "month", as: "mes" },
          { op: "period", column: "data", unit: "weekday", as: "dia" },
          { op: "select", columns: ["mes", "dia"] },
        ],
        sql: "SELECT strftime('%Y-%m',data) AS mes, strftime('%w',data) AS dia FROM r1",
      },
      results,
    );
    assert.deepEqual(result.rows, [
      { mes: "2026-01", dia: saturday },
      { mes: "2026-01", dia: thursday },
    ]);
  });
  void it(engine + " retains only matching installments after a projection", async () => {
    const results = sources();
    results.set(
      "r3",
      await run(
        { ids: ["r1"], steps: [project], sql: "SELECT aluno,valor_reais FROM r1" },
        results,
      ),
    );
    const result = await run(
      {
        ids: ["r3"],
        steps: [{ op: "filter", column: "aluno", test: "eq", value: "A" }],
        sql: "SELECT * FROM r3 WHERE aluno='A'",
      },
      results,
    );
    assert.deepEqual(result.installments, ["P1"]);
  });
}
void it("keeps only the group reference in coverage and diagnostics", async () => {
  const results = sources();
  const result = await calculate(
    {
      ids: ["r1"],
      steps: [{ op: "filter", column: "aluno", test: "eq", value: "GRUPO_1" }, count],
    },
    { results, engine: "steps", groups },
  );
  assert.equal(result.coverage?.[0]?.filters.aluno, "GRUPO_1");
});
void it("rejects oversized step input without truncation", async () => {
  const results = sources();
  results.get("r1")!.rows = Array.from({ length: 30001 }, () => ({ aluno: "A" }));
  await assert.rejects(
    async () => calculate({ ids: ["r1"], steps: [count] }, { results, engine: "steps" }),
    /limite/,
  );
});

void it("does not expand a saved group in a later scope error", async () => {
  const results = sources();
  const saved = await calculate(
    { ids: ["r1"], steps: [{ op: "filter", column: "aluno", test: "eq", value: "GRUPO_1" }] },
    { results, engine: "steps", groups },
  );
  results.set("r3", saved);
  await assert.rejects(
    () =>
      calculate(
        { ids: ["r3"], steps: [{ op: "filter", column: "aluno", test: "eq", value: "C" }] },
        { results, engine: "steps", groups },
      ),
    /GRUPO_1/,
  );
});

void it("narrows an exclusive upper bound to the previous civil day", async () => {
  const results = sources();
  const result = await calculate(
    { ids: ["r1"], steps: [{ op: "filter", column: "data", test: "lt", value: "2026-01-11" }] },
    { results, engine: "steps" },
  );
  assert.equal(result.coverage?.[0]?.filters.ate, "2026-01-10");
});

void it("uses a joined table only for membership without inheriting its marker", async () => {
  const results = sources();
  const saved = await calculate(
    { ids: ["r1", "r2"], sql: "SELECT DISTINCT r1.aluno,r1.valor_reais,r2.item" + relation },
    { results, engine: "sql" },
  );
  assert.equal(saved.joined, true);
  results.set("r3", saved);
  const filtered = await calculate(
    {
      ids: ["r1", "r3"],
      sql: "SELECT aluno,valor_reais FROM r1 WHERE aluno IN (SELECT aluno FROM r3)",
    },
    { results, engine: "sql" },
  );
  assert.equal(filtered.joined, undefined);
  results.set("r4", filtered);
  const total = await calculate(
    { ids: ["r4"], sql: "SELECT SUM(valor_reais) AS total_reais FROM r4" },
    { results, engine: "sql" },
  );
  assert.equal(total.rows[0]?.total_reais, 300);
});

void it("keeps the identity of distinct projected rows when switching engines", async () => {
  const results = sources();
  const saved = await calculate(
    { ids: ["r1", "r2"], sql: "SELECT DISTINCT r1.aluno,r1.valor_reais" + relation },
    { results, engine: "sql" },
  );
  results.set("r3", saved);
  const total = await calculate(
    { ids: ["r3"], steps: [{ op: "group", by: [], metrics: { total_reais: "sum:valor_reais" } }] },
    { results, engine: "steps" },
  );
  assert.equal(total.rows[0]?.total_reais, 300);
  assert.equal(total.joined, undefined);
});
