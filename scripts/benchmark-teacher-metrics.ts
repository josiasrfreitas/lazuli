// node --env-file=.env --import tsx scripts/benchmark-teacher-metrics.ts [samples]
import { db } from "../packages/db/src/client.js";
import { teacherIdentityWhere } from "../packages/api/src/teachers/identity.js";
import { teacherMetrics } from "../packages/api/src/teachers/metrics.js";
import { teacherCurrentCohort } from "../packages/api/src/teachers/read.js";

import { benchmarkPercentiles } from "./lib/benchmark-percentiles.js";

const DEFAULT_REPETITIONS = 31;
const repetitions = Number(process.argv[2] ?? DEFAULT_REPETITIONS);
if (!Number.isSafeInteger(repetitions) || repetitions < 1)
  throw new Error("Pass a positive integer sample count.");
const now = new Date();

try {
  const teachers = await db.user.findMany({
    where: { deletedAt: null, AND: [teacherIdentityWhere] },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  let largest: { id: string; students: number; classes: number } | undefined;
  for (const teacher of teachers) {
    const cohort = await teacherCurrentCohort({ database: db, teacherId: teacher.id, now });
    if (!largest || cohort.studentCount > largest.students)
      largest = {
        id: teacher.id,
        students: cohort.studentCount,
        classes: cohort.currentClasses.length,
      };
  }
  if (!largest) throw new Error("No teacher records in the database.");

  // Capture the real model operations for this cohort, including their original select/where.
  // Replaying each operation on its own removes contention with sibling queries.
  const reads = new Map<string, () => Promise<void>>();
  const capture = db.$extends({
    query: {
      $allModels: {
        $allOperations({ model, operation, args, query }) {
          const select = "select" in args ? args.select : null;
          let label: string = model + "." + operation;
          if (model === "ClassSession" || model === "PedagogicalOccurrence") {
            const detail = select && typeof select === "object" && "id" in select;
            label += detail ? " (teacher)" : " (student health)";
          }
          if (reads.has(label)) throw new Error("Duplicate benchmark label: " + label);
          reads.set(label, async () => {
            await query(args);
          });
          return query(args);
        },
      },
    },
  });
  const executor = db.$kysely.getExecutor();
  const kysely = db.$kysely.withPlugin({
    transformQuery({ node, queryId }) {
      const compiled = executor.compileQuery(node, queryId);
      const label = "Student health attendance (SQL)";
      if (reads.has(label)) throw new Error("Unexpected additional SQL query during capture.");
      reads.set(label, async () => {
        await db.$kysely.executeQuery(compiled);
      });
      return node;
    },
    transformResult({ result }) {
      return Promise.resolve(result);
    },
  });
  const instrumented = new Proxy(db, {
    get(_target, field: keyof typeof capture | "$kysely") {
      return field === "$kysely" ? kysely : Reflect.get(capture, field);
    },
  });
  const input = { teacherId: largest.id, now };
  await teacherMetrics(instrumented, input);
  reads.set("complete metrics", async () => {
    await teacherMetrics(db, input);
  });
  const operations = [...reads.entries()];
  const times = new Map(operations.map(([label]) => [label, [] as number[]]));
  for (const [, read] of operations) await read();
  // Rotate the starting operation to spread drift in host load over all measurements.
  for (let round = 0; round < repetitions; round++) {
    for (let index = 0; index < operations.length; index++) {
      const [label, read] = operations[(index + round) % operations.length]!;
      const start = performance.now();
      await read();
      times.get(label)!.push(performance.now() - start);
    }
  }
  process.stdout.write(
    JSON.stringify(
      {
        unit: "ms",
        date: now.toISOString(),
        classes: largest.classes,
        students: largest.students,
        isolated: Object.fromEntries(
          [...times].map(([label, values]) => [
            label,
            { samples: values.length, ...benchmarkPercentiles(values) },
          ]),
        ),
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  await db.$disconnect();
}
