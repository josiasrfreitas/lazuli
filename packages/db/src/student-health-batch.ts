import { saoPauloDateOnly } from "@lazuli/domain";
import type { TransactionClient } from "./client.js";
import type { Prisma } from "./generated/prisma/client.js";
import {
  healthEnrollmentSelect,
  healthWindows,
  summarizeHealth,
  type HealthResult,
} from "./student-health.js";
import { readHealthAttendanceBatch } from "./student-health-batch-attendance.js";

/** A page shares enrollment, session and occurrence reads; calculations remain per student. */
export async function readStudentHealthBatch(input: {
  database: Pick<TransactionClient, "student" | "enrollment" | "$kysely" | "pedagogicalOccurrence">;
  ids: string[];
  now: Date;
  /** Occurrence visibility for a scoped reader; administrative reads pass none. */
  visibleOccurrences?: Prisma.PedagogicalOccurrenceWhereInput | undefined;
}): Promise<Array<HealthResult & { studentId: string }>> {
  const today = new Date(saoPauloDateOnly(input.now));
  const students = await input.database.student.findMany({
    where: { id: { in: input.ids }, deletedAt: null },
    select: { id: true },
  });
  if (students.length === 0) return [];
  const enrollments = await input.database.enrollment.findMany({
    where: {
      studentId: { in: students.map((student) => student.id) },
      deletedAt: null,
      entryDate: { lte: today },
      class: {
        deletedAt: null,
        semester: { deletedAt: null, startDate: { lte: today }, endDate: { gte: today } },
      },
    },
    select: { ...healthEnrollmentSelect(today), studentId: true },
  });
  const [attendance, occurrences] = await Promise.all([
    readHealthAttendanceBatch({ database: input.database, enrollments, today }),
    readOccurrences({
      database: input.database,
      enrollments,
      today,
      visible: input.visibleOccurrences,
    }),
  ]);
  return students.map(({ id }) => ({
    studentId: id,
    ...summarizeHealth({
      enrollments: enrollments.filter((row) => row.studentId === id),
      attendance: attendance.filter((row) => row.studentId === id),
      occurrences: occurrences
        .filter((row) => row.studentId === id)
        .map((row) => ({
          interventions: row.interventions.filter((link) => link.intervention.studentId === id),
        })),
      now: input.now,
    }),
  }));
}

type BatchEnrollment = import("./student-health.js").HealthEnrollment & { studentId: string };
type HealthOccurrence = {
  studentId: string;
  interventions: Array<{ interventionId: string; intervention: { studentId: string } }>;
};
async function readOccurrences(input: {
  database: Pick<Prisma.TransactionClient, "pedagogicalOccurrence">;
  enrollments: BatchEnrollment[];
  today: Date;
  visible?: Prisma.PedagogicalOccurrenceWhereInput | undefined;
}): Promise<HealthOccurrence[]> {
  const windows = new Map<string, ReturnType<typeof healthWindows>>();
  const classIds = new Set<string>();
  const studentIds = new Set<string>();
  let firstStart = Infinity;
  let lastEnd = -Infinity;
  for (const enrollment of input.enrollments) {
    for (const window of healthWindows([enrollment])) {
      const key = `${enrollment.studentId}:${window.classId}`;
      const prior = windows.get(key);
      if (prior) prior.push(window);
      else windows.set(key, [window]);
      studentIds.add(enrollment.studentId);
      classIds.add(window.classId);
      firstStart = Math.min(firstStart, window.startDate.getTime());
      lastEnd = Math.max(lastEnd, window.endDate.getTime());
    }
  }
  if (windows.size === 0) return [];
  // One session predicate covers the cohort. A student can leave and rejoin the same class.
  const candidates = await input.database.pedagogicalOccurrence.findMany({
    where: {
      deletedAt: null,
      studentId: { in: [...studentIds] },
      classSession: {
        deletedAt: null,
        classId: { in: [...classIds] },
        date: {
          gte: new Date(firstStart),
          lte: new Date(Math.min(lastEnd, input.today.getTime())),
        },
      },
      ...(input.visible ? { AND: [input.visible] } : {}),
    },
    select: {
      studentId: true,
      classSession: { select: { classId: true, date: true } },
      interventions: {
        where: {
          deletedAt: null,
          intervention: { deletedAt: null, performedOn: { lte: input.today } },
        },
        select: { interventionId: true, intervention: { select: { studentId: true } } },
      },
    },
  });
  return candidates.filter(({ studentId, classSession }) => {
    if (!classSession) return false;
    const { date, classId } = classSession;
    return windows
      .get(`${studentId}:${classId}`)
      ?.some(
        (window) =>
          date >= window.startDate &&
          date <= window.endDate &&
          (!window.exitDate || date < window.exitDate),
      );
  });
}
