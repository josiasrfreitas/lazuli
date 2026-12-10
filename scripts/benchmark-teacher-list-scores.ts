// From the repository root: node --env-file=.env --import tsx scripts/benchmark-teacher-list-scores.ts
import { db } from "../packages/db/src/client.js";
import { teacherIdentityWhere } from "../packages/api/src/teachers/identity.js";
import { teacherMetrics } from "../packages/api/src/teachers/metrics.js";
import { teacherListScores } from "../packages/api/src/teachers/list-scores.js";
import { readTeacher, teacherCurrentCohort } from "../packages/api/src/teachers/read.js";

import { benchmarkPercentiles } from "./lib/benchmark-percentiles.js";

const now = new Date();
const samples = 25;
const pageSize = 25;

async function elapsed<T>(operation: Promise<T>, start: number): Promise<number> {
  await operation;
  return performance.now() - start;
}

try {
  const teachers = await db.user.findMany({
    where: { AND: [teacherIdentityWhere], deletedAt: null },
    select: { id: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: pageSize,
  });
  if (teachers.length === 0) throw new Error("No teacher records in the database.");
  let largest: { id: string; students: number } | undefined;
  for (const { id } of teachers) {
    const cohort = await teacherCurrentCohort({ database: db, teacherId: id, now });
    if (!largest || largest.students < cohort.studentCount)
      largest = { id, students: cohort.studentCount };
  }
  if (!largest) throw new Error("No benchmark target.");
  const target = largest;
  const listInput = { ids: teachers.map((row) => row.id), now };
  const score = (): ReturnType<typeof teacherListScores> => teacherListScores(db, listInput);
  const observations = new Map<string, number[]>();
  const rowsReturned = new Map<string, number>();
  function record(label: string, ms: number): void {
    const values = observations.get(label);
    if (values) values.push(ms);
    else observations.set(label, [ms]);
  }

  // Model wall times include Prisma materialization. Concurrent operations can overlap.
  const profile = db.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const start = performance.now();
          const result = await query(args);
          const label = model + "." + operation;
          record(label, performance.now() - start);
          if (Array.isArray(result)) rowsReturned.set(label, result.length);
          return result;
        },
      },
    },
  });

  const queryStarts = new WeakMap<object, number>();
  const measuredSql = db.$kysely.withPlugin({
    transformQuery({ queryId, node }) {
      queryStarts.set(queryId, performance.now());
      return node;
    },
    transformResult({ queryId, result }) {
      const start = queryStarts.get(queryId);
      if (start !== undefined) record("attendanceAggregate", performance.now() - start);
      rowsReturned.set("attendanceAggregate", result.rows.length);
      return Promise.resolve(result);
    },
  });
  const measuredDb = new Proxy(db, {
    get(_target, property: keyof typeof db): (typeof db)[keyof typeof db] {
      if (property === "$kysely") return measuredSql;
      return Reflect.get(profile, property) as (typeof db)[keyof typeof db];
    },
  });

  async function runRecord(withList: boolean): Promise<{ header: number; metrics: number }> {
    const list = withList ? score() : undefined;
    const start = performance.now();
    const [header, metrics] = await Promise.all([
      elapsed(readTeacher(db, target.id), start),
      elapsed(teacherMetrics(db, { teacherId: target.id, now }), start),
    ]);
    await list;
    return { header, metrics };
  }
  await score();
  await runRecord(false);
  for (let round = 0; round < samples; round++) {
    const start = performance.now();
    await teacherListScores(measuredDb, listInput);
    record("scoreTotal", performance.now() - start);
    for (const concurrently of round % 2 === 0 ? [false, true] : [true, false]) {
      const result = await runRecord(concurrently);
      const source = concurrently ? "withScores" : "withoutScores";
      record(source + ".header", result.header);
      record(source + ".metrics", result.metrics);
    }
  }
  process.stdout.write(
    JSON.stringify(
      {
        date: now.toISOString(),
        unit: "ms",
        teachersOnPage: teachers.length,
        scope: "server reads for a record with an uncached profile",
        studentsInLargestCohort: target.students,
        samples,
        rowsReturned: Object.fromEntries(rowsReturned),
        timings: Object.fromEntries(
          [...observations].map(([name, times]) => [name, benchmarkPercentiles(times)]),
        ),
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  await db.$disconnect();
}
