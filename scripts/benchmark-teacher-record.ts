// From the repository root: node --env-file=.env --import tsx scripts/benchmark-teacher-record.ts
import { db } from "../packages/db/src/client.js";
import { teacherIdentityWhere } from "../packages/api/src/teachers/identity.js";
import { teacherMetrics } from "../packages/api/src/teachers/metrics.js";
import { readTeacher } from "../packages/api/src/teachers/read.js";

import { benchmarkPercentiles, type BenchmarkPercentiles } from "./lib/benchmark-percentiles.js";

const now = new Date();
const samplesPerTeacher = 25;
type Timings = {
  header: number;
  metrics: number;
  complete: number;
};
type RecordSample = {
  students: number;
  classes: number;
  timings: Timings;
};

async function timed<T>(work: Promise<T>, start: number): Promise<{ data: T; ms: number }> {
  const data = await work;
  return { data, ms: performance.now() - start };
}

// Direct entry reads the profile and metrics concurrently. A fresh list row supplies a cached header.
async function measure(teacherId: string): Promise<RecordSample> {
  const start = performance.now();
  const [profile, metrics] = await Promise.all([
    timed(readTeacher(db, teacherId), start),
    timed(teacherMetrics(db, { teacherId, now }), start),
  ]);
  return {
    students: metrics.data.studentCount,
    classes: metrics.data.classes.length,
    timings: {
      header: profile.ms,
      metrics: metrics.ms,
      complete: Math.max(profile.ms, metrics.ms),
    },
  };
}

function summarize(
  runs: Timings[],
): Record<keyof Timings, BenchmarkPercentiles> & { samples: number } {
  return {
    samples: runs.length,
    header: benchmarkPercentiles(runs.map((row) => row.header)),
    metrics: benchmarkPercentiles(runs.map((row) => row.metrics)),
    complete: benchmarkPercentiles(runs.map((row) => row.complete)),
  };
}

try {
  const teachers = await db.user.findMany({
    where: { AND: [teacherIdentityWhere], deletedAt: null },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  if (teachers.length === 0) throw new Error("The database has no teacher records.");
  const records = [];
  for (const { id } of teachers) {
    const warmup = await measure(id);
    records.push({ id, students: warmup.students, classes: warmup.classes, runs: [] as Timings[] });
  }

  for (let round = 0; round < samplesPerTeacher; round++) {
    for (const record of records) {
      const { timings } = await measure(record.id);
      record.runs.push(timings);
    }
  }

  const output = {
    date: now.toISOString(),
    unit: "ms",
    scope: "server reads for a record with an uncached profile",
    samplesPerTeacher,
    warmupsPerTeacher: 1,
    teachers: records.length,
    all: summarize(records.flatMap((record) => record.runs)),
    records: records
      .toSorted((left, right) => left.students - right.students || left.classes - right.classes)
      .map(({ students, classes, runs }) => ({ students, classes, ...summarize(runs) })),
  };
  process.stdout.write(JSON.stringify(output, null, 2) + "\n");
} finally {
  await db.$disconnect();
}
