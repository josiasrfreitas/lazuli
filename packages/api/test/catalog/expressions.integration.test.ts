import assert from "node:assert/strict";
import { it } from "node:test";
import { db } from "@lazuli/db";
import { sql } from "kysely";
import { compileExpressions } from "../../src/catalog/expressions/index.js";

void it("compares adjacent months per class and shares the full grouped total", async () => {
  const fact = {
    measures: [{ name: "previsto", unit: "money", aggregation: "sum" }],
    dimensions: [
      { name: "turma", kind: "category" },
      { name: "mes", kind: "time" },
    ],
  } as const;
  const result = compileExpressions(
    { sql, fact },
    {
      groupBy: ["turma", "mes"],
      expressions: ["pct_change", "share", "median"].map((fn) => ({
        as: fn,
        expr: { fn, args: ["previsto"] },
      })),
    },
  );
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
      ('B', date '2025-02-01', 200), ('B', date '2025-01-01', 0)
    ) as source(turma,mes,previsto)
    group by ${sql.join(result.groupBy)} order by ${sql.join(result.orderBy)}
  `.execute(db.$kysely);
  assert.deepEqual(
    rows.map((row) => (row.change === null ? null : Number(row.change))),
    [null, 1, null, null, null],
  );
  assert.deepEqual(
    rows.map((row) => Number(row.median)),
    [0.5, 2, 1, 0, 2],
  );
  assert.deepEqual(
    rows.map((row) => Number(row.share)),
    [0.166667, 0.333333, 0.166667, 0, 0.333333],
  );
  assert.ok(Math.abs(rows.reduce((sum, row) => sum + Number(row.share), 0) - 1) < 0.000003);
});
