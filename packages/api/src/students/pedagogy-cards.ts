import type { Prisma } from "@lazuli/db";
import {
  compareWithClass,
  computeCompensatedAttendance,
  saoPauloDateOnly,
  type AcademicGrade,
  type AttendanceProgress,
  type ClassComparison,
} from "@lazuli/domain";
import type { Context } from "../trpc/context.js";
import { notFound } from "../trpc/errors.js";
import {
  historyEnrollmentSelect,
  historyRows,
  historyWindow,
  loadHistorySessions,
  type HistoryRow,
  type HistoryWindow,
} from "./attendance-history.js";
import { toDateOnlyString } from "./date-rules.js";
import { STUDENT_NOT_FOUND_MESSAGE } from "./errors.js";

type Input = { database: Context["db"]; id: string; now: Date };
const MONTH_LENGTH = 7;
const gradesSelect = {
  select: {
    deletedAt: true,
    grades: { where: { deletedAt: null }, select: { phase: true, competence: true, score: true } },
  },
} satisfies Prisma.PedagogicalProgressSelect["assessment"];
const progressSelect = {
  id: true,
  stageId: true,
  assessmentId: true,
  startDate: true,
  endDate: true,
  stage: { select: { name: true } },
  assessment: gradesSelect,
  enrollment: {
    select: {
      ...historyEnrollmentSelect,
      class: { select: { ...historyEnrollmentSelect.class.select, scheduleType: true } },
    },
  },
} satisfies Prisma.PedagogicalProgressSelect;
type Progress = Prisma.PedagogicalProgressGetPayload<{ select: typeof progressSelect }>;

type LessonState = "PRESENT" | "ABSENT" | "COMPENSATED" | "UNRECORDED";
type StageCards = {
  progressId: string;
  enrollmentId: string;
  classId: string;
  stage: string;
  from: string;
  attendance: {
    progress: AttendanceProgress;
    lessons: { id: string; date: string; state: LessonState }[];
    months: { month: string; heldSessions: number; percent: number | null }[];
  };
  grades: ClassComparison & {
    /** Why there is no class average; null when there is one or nothing was graded yet. */
    withoutClass: "NOT_A_GROUP" | "FEW_CLASSMATES" | null;
  };
};

/** Attendance and grades of each stage in progress, newest first, for the cards of the record. */
export async function readStudentPedagogyCards(
  input: Input,
): Promise<{ today: string; stages: StageCards[] }> {
  const student = await input.database.student.findFirst({
    where: { id: input.id, deletedAt: null },
    select: { id: true },
  });
  if (!student) throw notFound(STUDENT_NOT_FOUND_MESSAGE);
  const today = saoPauloDateOnly(input.now);
  const rows = await input.database.pedagogicalProgress.findMany({
    where: {
      deletedAt: null,
      startDate: { lte: new Date(today) },
      enrollment: { studentId: input.id, deletedAt: null, class: { deletedAt: null } },
    },
    orderBy: [{ startDate: "desc" }, { id: "asc" }],
    select: progressSelect,
  });
  const current = rows.filter((row) => isCurrent(row, today));
  return {
    today,
    stages: await Promise.all(
      current.map((progress) =>
        stageCards(input.database, { progress, parts: sameStage(rows, progress), today }),
      ),
    ),
  };
}

function isCurrent({ endDate, enrollment }: Progress, today: string): boolean {
  const end = toDateOnlyString(endDate);
  const exit = toDateOnlyString(enrollment.exitDate);
  return (
    toDateOnlyString(enrollment.entryDate) <= today &&
    (end === null || end >= today) &&
    (exit === null || exit > today)
  );
}

/** A transfer continues the same assessment in another class; its lessons belong to the stage. */
function sameStage(rows: Progress[], progress: Progress): Progress[] {
  return rows.filter(
    (row) =>
      row.id === progress.id ||
      (progress.assessmentId !== null && row.assessmentId === progress.assessmentId),
  );
}

async function stageCards(
  database: Context["db"],
  { progress, parts, today }: { progress: Progress; parts: Progress[]; today: string },
): Promise<StageCards> {
  const windows = parts.flatMap((part) => stageWindow(part, today));
  const [sessions, grades] = await Promise.all([
    loadHistorySessions({ database }, windows),
    stageGrades(database, { progress, today }),
  ]);
  return {
    progressId: progress.id,
    enrollmentId: progress.enrollment.id,
    classId: progress.enrollment.classId,
    stage: progress.stage.name,
    from: parts.map((part) => toDateOnlyString(part.startDate)).toSorted()[0]!,
    attendance: stageAttendance(historyRows(sessions, windows).filter((row) => row.confirmed)),
    grades,
  };
}

/** The part of the enrollment window this stage covers, its last day included. */
function stageWindow(part: Progress, today: string): HistoryWindow[] {
  const window = historyWindow(part.enrollment, today);
  if (!window) return [];
  const startDate = new Date(Math.max(window.startDate.getTime(), part.startDate.getTime()));
  const endDate = new Date(
    Math.min(window.endDate.getTime(), part.endDate?.getTime() ?? window.endDate.getTime()),
  );
  return startDate <= endDate ? [{ enrollment: part.enrollment, startDate, endDate }] : [];
}

function stageAttendance(rows: HistoryRow[]): StageCards["attendance"] {
  const lessons = rows.toSorted((left, right) =>
    `${left.date} ${left.startTime}`.localeCompare(`${right.date} ${right.startTime}`),
  );
  const months = [...new Set(lessons.map((row) => row.date.slice(0, MONTH_LENGTH)))];
  return {
    progress: attendanceOf(lessons),
    lessons: lessons.map((row) => ({ id: row.id, date: row.date, state: lessonState(row) })),
    months: months.map((month) => {
      const { heldSessions, percent } = attendanceOf(
        lessons.filter((row) => row.date.startsWith(month)),
      );
      return { month, heldSessions, percent };
    }),
  };
}

function attendanceOf(rows: HistoryRow[]): AttendanceProgress {
  return computeCompensatedAttendance(
    rows.map((row) => ({
      minutes: row.minutes,
      status: row.status === "PRESENT" || row.status === "ABSENT" ? row.status : null,
      compensatedMinutes: row.compensatedMinutes,
    })),
  );
}

/** A lesson counts as made up only when the whole absence was. */
function lessonState(row: HistoryRow): LessonState {
  if (row.status === "PRESENT") return "PRESENT";
  if (row.status !== "ABSENT") return "UNRECORDED";
  return row.minutes > 0 && row.compensatedMinutes >= row.minutes ? "COMPENSATED" : "ABSENT";
}

async function stageGrades(
  database: Context["db"],
  { progress, today }: { progress: Progress; today: string },
): Promise<StageCards["grades"]> {
  const isGroup = progress.enrollment.class.scheduleType === "REGULAR";
  const classmates = isGroup ? await classmateGrades(database, { progress, today }) : [];
  const comparison = compareWithClass(academicGrades(progress.assessment), classmates);
  if (comparison.average === null || comparison.classAverage !== null)
    return { ...comparison, withoutClass: null };
  return { ...comparison, withoutClass: isGroup ? "FEW_CLASSMATES" : "NOT_A_GROUP" };
}

/** Classmates enrolled today in the same class and stage. Their grades never leave the server. */
async function classmateGrades(
  database: Context["db"],
  { progress, today }: { progress: Progress; today: string },
): Promise<AcademicGrade[][]> {
  const day = new Date(today);
  const rows = await database.pedagogicalProgress.findMany({
    where: {
      id: { not: progress.id },
      stageId: progress.stageId,
      deletedAt: null,
      startDate: { lte: day },
      OR: [{ endDate: null }, { endDate: { gte: day } }],
      enrollment: {
        id: { not: progress.enrollment.id },
        classId: progress.enrollment.classId,
        deletedAt: null,
        student: { deletedAt: null },
        entryDate: { lte: day },
        OR: [{ exitDate: null }, { exitDate: { gt: day } }],
      },
    },
    select: { assessment: gradesSelect },
  });
  return rows.map((row) => academicGrades(row.assessment));
}

function academicGrades(assessment: Progress["assessment"]): AcademicGrade[] {
  if (!assessment || assessment.deletedAt) return [];
  return assessment.grades.map(({ phase, competence, score }) => ({
    phase,
    competence,
    score: Number(score),
  }));
}
