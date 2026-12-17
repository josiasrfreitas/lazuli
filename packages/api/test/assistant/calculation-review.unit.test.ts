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
function runSteps(input: Input, results: Results): Promise<Result> {
  return calculate(input, { engine: "steps", groups, results });
}
for (const serialized of [0, 1]) {
  void it("guards share denominators on a saved join, JSON=" + String(serialized), async () => {
    const results = sources();
    const saved = await runSteps({ ids: ["r1", "r2"], steps: [join] }, results);
    const wire = JSON.stringify(saved);
    results.set("r3", [saved, JSON.parse(wire) as Result][serialized]!);
    await assert.rejects(
      () =>
        runSteps(
          { ids: ["r3"], steps: [{ op: "share", column: "valor_reais", as: "pct" }] },
          results,
        ),
      /repetiu|identidade/,
    );
  });
}
void it("accepts a member of a saved group without disclosing the member", async () => {
  const results = sources();
  results.set(
    "r3",
    await runSteps(
      { ids: ["r1"], steps: [{ op: "filter", column: "aluno", test: "eq", value: "GRUPO_1" }] },
      results,
    ),
  );
  const member = await runSteps(
    { ids: ["r3"], steps: [{ op: "filter", column: "aluno", test: "eq", value: "A" }, count] },
    results,
  );
  assert.equal(member.rows[0]?.total, 1);
  assert.equal(member.coverage?.[0]?.filters.aluno, "GRUPO_1");
});
void it("warns instead of counting rows excluded by a saved top result", async () => {
  const results = sources();
  results.set(
    "r3",
    await runSteps(
      { ids: ["r1"], steps: [{ op: "sort", column: "valor_reais", limit: 1 }] },
      results,
    ),
  );
  const saved = JSON.stringify(results.get("r3"));
  results.set("r3", JSON.parse(saved) as Result);
  assert.equal(results.get("r3")?.coverage?.[0]?.filters.recorte_parcial, undefined);
  await assert.rejects(
    () =>
      runSteps(
        {
          ids: ["r3"],
          steps: [{ op: "filter", column: "data", test: "eq", value: "2026-01-22" }, count],
        },
        results,
      ),
    /recorte/,
  );
  assert.equal(results.get("r3")?.partial, true);
});
void it("compares instants as business days in filters", async () => {
  const results = sources();
  results.get("r1")!.rows[0]!.data = "2026-02-01T01:00:00Z";
  const result = await runSteps(
    { ids: ["r1"], steps: [{ op: "filter", column: "data", test: "eq", value: "2026-01-31" }] },
    results,
  );
  assert.equal(result.rows.length, 1);
});
void it("retains only contributing installments after distinct and filter", async () => {
  const result = await runSteps(
    {
      ids: ["r1"],
      steps: [
        { op: "distinct", by: ["aluno", "parcela"] },
        { op: "filter", column: "aluno", test: "eq", value: "A" },
      ],
    },
    sources(),
  );
  assert.deepEqual(result.installments, ["P1"]);
});
void it("checks abort during a single long step", async (context) => {
  const controller = new AbortController();
  const results = sources();
  results.get("r1")!.rows = Array.from({ length: 2048 }, () => ({ aluno: "A" }));
  let calls = 0;
  context.mock.method(controller.signal, "throwIfAborted", () => {
    if (++calls === 2100) {
      controller.abort();
      throw controller.signal.reason;
    }
  });
  await assert.rejects(
    () =>
      calculate(
        { ids: ["r1"], steps: [count] },
        { results, engine: "steps", signal: controller.signal },
      ),
    { name: "AbortError" },
  );
});
void it("keeps the contributors of collapsed distinct rows", async () => {
  const results = sources();
  results.get("r1")!.rows[1]!.aluno = "A";
  const result = await runSteps(
    { ids: ["r1"], steps: [{ op: "distinct", by: ["aluno"] }] },
    results,
  );
  assert.deepEqual(result.installments, ["P1", "P2"]);
});
function query(
  sql: string,
  { results, ids }: { results: Results; ids?: string[] },
): Promise<Result> {
  return calculate({ ids: ids ?? ["r1"], sql }, { results, engine: "sql" });
}
// The JUnit duration reader treats a literal greater-than sign as the end of a tag.
function queryLabel(sql: string): string {
  return sql.replaceAll("<>", "!=").replaceAll(">", " greater than ");
}
for (const sql of [
  "SELECT SUM(COALESCE(r1.valor_reais,0)) AS total_reais" + relation,
  "SELECT AVG(CASE WHEN item>0 THEN r1.valor_reais ELSE 0 END) AS total_reais" + relation,
  "SELECT SUM(r1.valor_reais*2) AS total_reais" + relation,
  "WITH entries AS (SELECT r1.valor_reais" +
    relation +
    ") SELECT SUM(valor_reais) AS total_reais FROM entries",
  "SELECT SUM(valor_reais) AS total_reais FROM (SELECT r1.valor_reais" + relation + ")",
]) {
  void it("guards aggregate expressions in " + queryLabel(sql), async () => {
    await assert.rejects(query(sql, { results: sources(), ids: ["r1", "r2"] }), /junção/);
  });
}
void it("allows independent aggregation before a join", async () => {
  const result = await query(
    "WITH totals AS (SELECT aluno, SUM(valor_reais) AS total_reais FROM r1 GROUP BY aluno) SELECT totals.aluno, totals.total_reais, r2.item FROM totals JOIN r2 ON totals.aluno=r2.aluno",
    { results: sources(), ids: ["r1", "r2"] },
  );
  assert.equal(result.rows.length, 4);
});
void it("checks direct SQL date filters on the business day", async () => {
  const results = sources();
  results.get("r1")!.rows[0]!.data = "2026-02-01T01:00:00Z";
  const result = await query("SELECT COUNT(*) AS n FROM r1 WHERE data='2026-01-31'", { results });
  assert.equal(result.rows[0]?.n, 1);
});
void it("traces installments contributing to a filtered sum", async () => {
  const result = await query(
    "SELECT SUM(valor_reais) FILTER (WHERE valor_reais > 100) AS total_reais FROM r1",
    { results: sources() },
  );
  assert.deepEqual(result.installments, ["P2"]);
});
for (const predicate of [
  "WHERE date(data) > '2026-01-15'",
  "WHERE substr(data,9,2) > '15'",
  "ORDER BY data DESC LIMIT 1",
]) {
  void it("rejects empty results from a saved SQL subset " + queryLabel(predicate), async () => {
    const results = sources();
    results.set("r3", await query("SELECT * FROM r1 " + predicate, { results }));
    await assert.rejects(
      query("SELECT COUNT(*) AS n FROM r3 WHERE data='2026-01-10'", { results, ids: ["r3"] }),
      /recorte/,
    );
  });
}
void it("allows pre-aggregated joins and ignores duplication in a distinct count", async () => {
  const result = await query(
    "WITH n AS (SELECT COUNT(DISTINCT r1.aluno) AS students" +
      relation +
      "), amounts AS (SELECT SUM(valor_reais) AS total_reais FROM r1) SELECT students,total_reais FROM n CROSS JOIN amounts",
    { results: sources(), ids: ["r1", "r2"] },
  );
  assert.deepEqual(result.rows, [{ students: 2, total_reais: 300 }]);
});
void it("checks the actual multiplicity of a filtered expression", async () => {
  const result = await query(
    "SELECT SUM(COALESCE(r1.valor_reais,0)) AS total_reais" + relation + " WHERE item IN (0,3)",
    { results: sources(), ids: ["r1", "r2"] },
  );
  assert.equal(result.rows[0]?.total_reais, 300);
});
void it("does not mark a nonrestrictive limit or expression as a subset", async () => {
  const result = await query("SELECT * FROM r1 WHERE substr(data,1,4)='2026' LIMIT 2", {
    results: sources(),
  });
  assert.equal(result.partial, undefined);
});
void it("protects partial rows even if a later date still matches", async () => {
  const results = sources();
  results.get("r1")!.rows[1]!.data = "2026-01-10";
  const saved = await runSteps(
    { ids: ["r1"], steps: [{ op: "sort", column: "valor_reais", direction: "desc", limit: 1 }] },
    results,
  );
  results.set("r3", saved);
  const sum = { op: "group", by: [], metrics: { total_reais: "sum:valor_reais" } };
  const warning = "Considera só as linhas de r3, que já era um recorte.";
  const filtered = await runSteps(
    {
      ids: ["r3"],
      steps: [{ op: "filter", column: "data", test: "eq", value: "2026-01-10" }, sum],
    },
    results,
  );
  assert.equal(filtered.rows[0]?.total_reais, 200);
  assert.equal(filtered.meaning, warning);
  const grouped = await runSteps({ ids: ["r3"], steps: [{ ...sum, by: ["aluno"] }] }, results);
  assert.equal(grouped.meaning, warning);
  results.set("r4", grouped);
  const reused = await runSteps(
    { ids: ["r4"], steps: [{ op: "select", columns: ["aluno"] }] },
    results,
  );
  assert.equal(reused.meaning, warning);
  const subtotal = await runSteps({ ids: ["r3"], steps: [sum] }, results);
  assert.equal(subtotal.rows[0]?.total_reais, 200);
  assert.equal(subtotal.meaning, undefined);
});
const member = (value: string): Input => ({ op: "filter", column: "aluno", test: "eq", value });
void it("does not treat the remaining group member as the full group", async () => {
  const results = sources();

  results.set("r3", await runSteps({ ids: ["r1"], steps: [member("GRUPO_1")] }, results));
  results.set("r4", await runSteps({ ids: ["r3"], steps: [member("A")] }, results));
  await assert.rejects(
    () => runSteps({ ids: ["r4"], steps: [member("B"), count] }, results),
    /recorte/,
  );
});
void it("drops obsolete grand totals when groups are filtered", async () => {
  const result = await runSteps(
    {
      ids: ["r1"],
      steps: [
        { op: "group", by: ["aluno"], metrics: { total_reais: "sum:valor_reais" } },
        { op: "filter", column: "aluno", test: "eq", value: "A" },
      ],
    },
    sources(),
  );
  assert.equal(result.rows[0]?.total_reais, 100);
  assert.equal(result.totals, undefined);
});
void it("tracks both operands of a right side difference", async () => {
  const results = sources();
  const table = results.get("r1")!;
  table.columns.push({ name: "desconto_reais", type: "number" });
  for (const row of table.rows) row.desconto_reais = 20;
  await assert.rejects(
    () =>
      runSteps(
        {
          ids: ["r2", "r1"],
          steps: [
            { ...join, right: "r1" },
            { op: "diff", column: "valor_reais", base: "desconto_reais", as: "net_reais" },
            { op: "group", by: [], metrics: { total_reais: "sum:net_reais" } },
          ],
        },
        results,
      ),
    /junção/,
  );
});
void it("checks the projected side of a CTE independently of join order", async () => {
  await assert.rejects(
    query(
      "WITH items AS (SELECT r1.valor_reais FROM r2 JOIN r1 ON r1.aluno=r2.aluno) SELECT SUM(valor_reais) AS total_reais FROM items",
      { results: sources(), ids: ["r1", "r2"] },
    ),
    /junção/,
  );
});
void it("keeps identities after a join on pre-aggregated amounts", async () => {
  const results = sources();
  const first = await query(
    "WITH totals AS (SELECT aluno, SUM(valor_reais) AS total_reais FROM r1 GROUP BY aluno) SELECT totals.aluno, totals.total_reais, r2.item FROM totals JOIN r2 ON totals.aluno=r2.aluno",
    { results, ids: ["r1", "r2"] },
  );
  results.set("r5", first);
  await assert.rejects(
    query("SELECT SUM(total_reais) AS total_reais FROM r5", { results, ids: ["r5"] }),
    /junção/,
  );
  assert.equal(first.joined, true);
});
for (const predicate of ["data <> '2026-01-10'", "data NOT IN ('2026-01-10')"]) {
  void it("warns after date exclusion with " + queryLabel(predicate), async () => {
    const results = sources();
    results.set("r5", await query("SELECT * FROM r1 WHERE " + predicate, { results }));
    await assert.rejects(
      query("SELECT COUNT(*) AS n FROM r5 WHERE data='2026-01-10'", { results, ids: ["r5"] }),
      /recorte/,
    );
  });
}
void it("limits join multiplicity checks to contributors of the aggregate filter", async () => {
  const out = await query(
    "SELECT SUM(r1.valor_reais) FILTER (WHERE item IN (0,3)) AS total_reais" + relation,
    { results: sources(), ids: ["r1", "r2"] },
  );
  assert.equal(out.rows[0]?.total_reais, 300);
});

void it("distinguishes a partial nonempty sum from an empty relation", async () => {
  const results = sources();
  results.get("r1")!.rows[1]!.data = "2026-01-10";
  results.set("r5", await query("SELECT * FROM r1 ORDER BY valor_reais DESC LIMIT 1", { results }));
  const out = await query(
    "SELECT SUM(valor_reais) AS total_reais FROM r5 WHERE data='2026-01-10'",
    { results, ids: ["r5"] },
  );
  assert.equal(out.meaning, "Considera só as linhas de r5, que já era um recorte.");
  assert.equal(out.rows[0]?.total_reais, 200);
});
void it("does not lose identity on a scalar denominator", async () => {
  const results = sources();
  const base = await query(
    "WITH n AS (SELECT COUNT(*) AS amount FROM r2) SELECT r1.valor_reais*1.0/n.amount AS valor_reais FROM r1 CROSS JOIN n ORDER BY valor_reais",
    { results, ids: ["r1", "r2"] },
  );
  assert.equal(base.joined, undefined);
  results.set("r5", base);
  const sum = await runSteps(
    { ids: ["r5"], steps: [{ op: "group", by: [], metrics: { total_reais: "sum:valor_reais" } }] },
    results,
  );
  assert.equal(sum.rows[0]?.total_reais, 75);
});

function singleStudent(): Results {
  const results = sources();
  for (const table of results.values()) {
    table.rows = table.rows.filter((row) => row.aluno === "A");
    table.total = table.rows.length;
  }
  return results;
}
for (const reverse of [false, true]) {
  const direct = reverse ? "r2 JOIN r1" : "r1 JOIN r2";
  const derived = reverse ? "r2 JOIN t" : "t JOIN r2";
  const order = reverse ? "attendance first" : "installments first";
  void it("checks unqualified CASE values with " + order, async () => {
    const sql =
      "SELECT SUM(CASE WHEN item >= 0 THEN valor_reais ELSE 0 END) AS total_reais FROM " +
      direct +
      " ON r1.aluno=r2.aluno";
    await assert.rejects(query(sql, { results: singleStudent(), ids: ["r1", "r2"] }), /junção/);
  });
  void it("tracks repeated one-group totals with " + order, async () => {
    const results = singleStudent();

    const sql =
      "WITH t AS (SELECT aluno,SUM(valor_reais) AS total_reais FROM r1 GROUP BY aluno) SELECT t.total_reais,r2.item FROM " +
      derived +
      " ON t.aluno=r2.aluno";
    const saved = await query(sql, { results, ids: ["r1", "r2"] });
    results.set("r5", saved);
    await assert.rejects(
      query("SELECT SUM(total_reais) AS total_reais FROM r5", { results, ids: ["r5"] }),
      /junção/,
    );
    const items = await query("SELECT SUM(item) AS total FROM r5", { results, ids: ["r5"] });
    assert.equal(items.rows[0]?.total, 3);
  });
}
for (const predicate of [
  "<> '2026-01-10'",
  "NOT IN ('2026-01-10')",
  "NOT LIKE '2026-01-1%'",
  "IS NOT '2026-01-10'",
]) {
  const inner = "SELECT * FROM r1 WHERE data " + predicate;
  for (const sql of [
    "WITH x AS (" + inner + ") SELECT * FROM x",
    "SELECT * FROM (" + inner + ") AS x",
  ]) {
    void it("tracks a nested date exclusion in " + queryLabel(sql), async () => {
      const results = sources();
      const saved = await query(sql, { results });
      assert.equal(saved.partial, true);
      results.set("r5", saved);
      await assert.rejects(
        query("SELECT COUNT(*) AS n FROM r5 WHERE data='2026-01-10'", { results, ids: ["r5"] }),
        /recorte/,
      );
    });
  }
}
