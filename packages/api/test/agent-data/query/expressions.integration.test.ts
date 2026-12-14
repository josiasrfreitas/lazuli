import assert from "node:assert/strict";
import { it } from "node:test";
import { db } from "@lazuli/db";
import { sql } from "kysely";
import { compileExpressions } from "../../../src/agent-data/query/expressions/index.js";

for (const groupBy of [
  ["curso", "mes", "turma"],
  ["curso", "mes", "turno", "sala", "trilha", "turma"],
]) {
  void it(`isolates sparse class histories and monthly shares with ${groupBy.length} dimensions`, async () => {
    const fact = {
      measures: [{ name: "previsto", unit: "money", aggregation: "sum" }],
      dimensions: [
        { name: "turma", kind: "category" },
        { name: "curso", kind: "category" },
        { name: "turno", kind: "category" },
        { name: "sala", kind: "category" },
        { name: "trilha", kind: "category" },
        { name: "mes", kind: "time" },
      ],
    } as const;
    const result = compileExpressions(fact, {
      groupBy,
      expressions: ["pct_change", "share", "median"].map((fn) => ({
        as: fn,
        expr: { fn, args: ["previsto"] },
      })),
    });
    assert.equal(result.status, "ok");
    const [change, share, median] = result.columns;
    assert.ok(change && share && median);
    const { rows } = await sql<{
      turma: string;
      change: string | null;
      share: string;
      median: string;
    }>`
      select turma, ${change.fragment} as change, ${share.fragment} as share, ${median.fragment} as median
      from (values
        ('A', date '2025-04-01', 100), ('A', date '2025-02-01', 200),
        ('A', date '2025-01-01', 51), ('A', date '2025-01-01', 49),
        ('B', date '2025-02-01', 400), ('B', date '2025-01-01', 0),
        ('B', date '2025-03-01', 200), ('B', date '2025-05-01', 100)
      ) as source(turma,mes,previsto)
      cross join (values (1,2,3,4)) as keys(curso,turno,sala,trilha)
      group by ${sql.join(result.groupBy)} order by ${sql.join(result.orderBy)}
    `.execute(db.$kysely);
    assert.deepEqual(
      rows.map((row) => (row.change === null ? null : Number(row.change))),
      [null, null, 1, null, -0.5, null, null],
    );
    assert.deepEqual(
      rows.map((row) => Number(row.median)),
      [0.5, 0, 2, 4, 2, 1, 1],
    );
    assert.deepEqual(
      rows.map((row) => Number(row.share)),
      [1, 0, 0.333333, 0.666667, 1, 1, 1],
    );
    assert.ok(
      Math.abs(rows.slice(2, 4).reduce((sum, row) => sum + Number(row.share), 0) - 1) < 0.000003,
    );
  });
}

for (const [name, kind, keys] of [
  ["ano", "text", sql`(values ('2023',100), ('2024',200), ('2026',400))`],
  [
    "ano",
    "date",
    sql`(values (date '2023-01-01',100), (date '2024-01-01',200), (date '2026-01-01',400))`,
  ],
  ["mes", "text", sql`(values ('2023-12',100), ('2024-01',200), ('2024-03',400))`],
] as const) {
  void it(`compares adjacent ${name} keys across years and skips gaps (${kind})`, async () => {
    const result = compileExpressions(
      {
        measures: [{ name: "valor", unit: "money", aggregation: "sum" }],
        dimensions: [{ name, kind: "time" }],
      },
      {
        groupBy: [name],
        expressions: [{ as: "crescimento", expr: { fn: "pct_change", args: ["valor"] } }],
      },
    );
    assert.equal(result.status, "ok");
    const [change] = result.columns;
    assert.ok(change);
    const { rows } = await sql<{ change: string | null }>`
      select ${change.fragment} as change from ${keys} as source(${sql.id(name)},valor)
      group by ${sql.join(result.groupBy)} order by ${sql.join(result.orderBy)}
    `.execute(db.$kysely);
    assert.deepEqual(
      rows.map((row) => (row.change === null ? null : Number(row.change))),
      [null, 1, null],
    );
  });
}

void it("groups an ungrouped literal once even with repeated source rows", async () => {
  const result = compileExpressions(
    { measures: [], dimensions: [] },
    { groupBy: [], expressions: [{ as: "constante", expr: 42 }] },
  );
  assert.equal(result.status, "ok");
  const [constant] = result.columns;
  assert.ok(constant);
  const { rows } = await sql<{ amount: string }>`
    select ${constant.fragment} as amount from (values (1),(1)) as source(id)
    group by ${sql.join(result.groupBy)}
  `.execute(db.$kysely);
  assert.deepEqual(
    rows.map((row) => Number(row.amount)),
    [42],
  );
});

void it("counts two occurrences of one payer without halving money per person", async () => {
  const result = compileExpressions(
    {
      dimensions: [],
      measures: [
        { name: "valor", unit: "money", aggregation: "sum" },
        {
          name: "pagador",
          label: "pagadores distintos",
          unit: "people",
          aggregation: "count_distinct",
        },
      ],
    },
    {
      groupBy: [],
      expressions: [
        { as: "linhas", expr: { fn: "count", args: ["pagador"] } },
        { as: "pessoas", expr: { fn: "count_distinct", args: ["pagador"] } },
        { as: "media", expr: { fn: "div", args: ["valor", "pagador"] } },
      ],
    },
  );
  assert.equal(result.status, "ok");
  const [lines, people, average] = result.columns;
  assert.ok(lines && people && average);
  assert.deepEqual(
    result.columns.map((column) => column.unit),
    ["count", "people", "money_per_person"],
  );
  const { rows } = await sql<{ lines: string; people: string; average: string }>`
    select ${lines.fragment} as lines, ${people.fragment} as people, ${average.fragment} as average
    from (values ('A',100),('A',200)) as source(pagador,valor)
    group by ${sql.join(result.groupBy)}
  `.execute(db.$kysely);
  assert.deepEqual(
    rows.map((row) => [Number(row.lines), Number(row.people), Number(row.average)]),
    [[2, 1, 3]],
  );
});
