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
