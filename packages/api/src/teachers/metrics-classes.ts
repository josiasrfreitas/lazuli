import { isUnfinishedLesson } from "./lesson-time.js";
import type { Prisma, TransactionClient } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";
import { computeEnrollmentsPercentInWindow } from "../attendance/percent.js";
import { mean } from "./metric-rules.js";
import type { MetricGroup, TeacherMetricsSummary } from "./metrics-types.js";
import { meetingsBetween, type TeacherMeeting } from "./schedule.js";

const PERCENT = 100;
const ISO_DATE_LENGTH = 10;
type Presence = TeacherMetricsSummary["classes"][number]["presence"];
export type ClassFacts = {
  presence: Map<string, Presence>;
  /** Lessons not finished yet, through the end of each class's semester, oldest first. */
  ahead: Map<string, Pick<TeacherMeeting, "date">[]>;
};

/** What the class page says about each class, read for all of them at once. */
export async function readClassFacts(
  database: TransactionClient,
  { classes, now }: { classes: MetricGroup[]; now: Date },
): Promise<ClassFacts> {
  if (classes.length === 0) return { presence: new Map(), ahead: new Map() };
  const [presence, ahead] = await Promise.all([
    readPresence(database, classes),
    readLessonsAhead(database, { classes, now }),
  ]);
  return { presence, ahead };
}

/** The calculation behind the attendance of the class page: one query per distinct semester. */
async function readPresence(
  database: TransactionClient,
  classes: MetricGroup[],
): Promise<ClassFacts["presence"]> {
  const bySemester = grouped(
    classes,
    ({ semester }) => `${semester.startDate.toISOString()}${semester.endDate.toISOString()}`,
  );
  const results = await Promise.all(
    [...bySemester.values()].map((group) =>
      computeEnrollmentsPercentInWindow({
        database,
        values: {
          semester: group[0]!.semester,
          enrollments: group.flatMap((row) => row.enrollments),
        },
      }),
    ),
  );
  const percents = new Map(results.flatMap((result) => [...result]));
  return new Map(
    classes.map((group) => {
      const students = group.enrollments.map(({ id, studentId }) => {
        const percent = percents.get(id)?.percent ?? null;
        return { studentId, percent: percent === null ? null : percent * PERCENT };
      });
      return [group.id, { average: mean(students.map((row) => row.percent)), students }] as const;
    }),
  );
}

async function readLessonsAhead(
  database: Prisma.TransactionClient,
  { classes, now }: { classes: MetricGroup[]; now: Date },
): Promise<ClassFacts["ahead"]> {
  const last = new Date(Math.max(...classes.map(({ semester }) => semester.endDate.getTime())));
  const meetings = await meetingsBetween({
    database,
    from: saoPauloDateOnly(now),
    through: last.toISOString().slice(0, ISO_DATE_LENGTH),
    now,
    classIds: classes.map((row) => row.id),
  });
  return grouped(
    meetings.filter((row) => isUnfinishedLesson(row, now)),
    (row) => row.classId,
  );
}

function grouped<Row>(rows: Row[], keyOf: (row: Row) => string): Map<string, Row[]> {
  const groups = new Map<string, Row[]>();
  for (const row of rows) groups.set(keyOf(row), [...(groups.get(keyOf(row)) ?? []), row]);
  return groups;
}
