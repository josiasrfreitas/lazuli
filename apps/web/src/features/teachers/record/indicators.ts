import copyPt from "../../../i18n/pt";
import { ABSENCE_LIMIT } from "./class-model";
import type { RecordClass, TeacherRecord } from "./format";

/** The questions the overview answers, in reading order. */
const INDICATORS = ["health", "absence", "grades", "records", "load", "occurrences"] as const;
export type IndicatorId = (typeof INDICATORS)[number];
export type HealthLevel = TeacherRecord["students"][number]["level"];
type Student = TeacherRecord["students"][number];

type CardCopy = { title: string; description: string; unlock: string };
const COPY: Readonly<Record<IndicatorId, CardCopy>> = {
  health: {
    title: copyPt.whichClassesNeedSupport,
    description: copyPt.followUpScoreByClass,
    unlock: copyPt.onTheFirstCallOrGrade,
  },
  absence: {
    title: copyPt.whoIsMissingLessons,
    description: copyPt.absencesInConfirmedCalls,
    unlock: copyPt.onTheFirstConfirmedCall,
  },
  grades: {
    title: copyPt.howAreTheGrades,
    description: copyPt.averageOfRecordedGrades,
    unlock: copyPt.whenTheFirstGradeIsRecorded,
  },
  records: {
    title: copyPt.areTheCallsUpToDate,
    description: copyPt.pastLessonsOldestToLatest,
    unlock: copyPt.onTheFirstConfirmedCall,
  },
  load: {
    title: copyPt.howIsTheWorkingWeek,
    description: copyPt.lessonHoursByDay,
    unlock: copyPt.whenThereIsAClass,
  },
  occurrences: {
    title: copyPt.whatWasRecordedAboutStudents,
    description: copyPt.incidentsLatestFirst,
    unlock: "",
  },
};
const COPY_BY_ID = new Map(Object.entries(COPY));
export const cardCopy = (id: IndicatorId): CardCopy => COPY_BY_ID.get(id)!;
/** Having none of these is not a gap to explain: "Para resolver" already names every lesson. */
const SILENT: ReadonlySet<IndicatorId> = new Set(["occurrences", "records"]);

/** Which questions already have an answer, and which wait for a first record. */
export function indicatorsOf(data: TeacherRecord): {
  ready: IndicatorId[];
  waiting: IndicatorId[];
} {
  const answered = new Map<IndicatorId, boolean>([
    ["health", data.coveredStudents > 0],
    ["absence", data.attendance.percent !== null],
    ["grades", data.grades !== null],
    ["records", data.calls.confirmed > 0],
    ["load", data.classes.length > 0],
    ["occurrences", data.occurrences.length > 0],
  ]);
  return {
    ready: INDICATORS.filter((id) => answered.get(id)),
    waiting: INDICATORS.filter((id) => !answered.get(id) && !SILENT.has(id)),
  };
}

export function countLevel(students: readonly Student[], level: HealthLevel): number {
  return students.filter((student) => student.level === level).length;
}

export const studentsOf = (row: RecordClass, data: TeacherRecord): Student[] =>
  data.students.filter(({ id }) => row.studentIds.includes(id));

/** A class without the number follows the measured ones, whatever the direction. */
export function rankedClasses(
  rows: readonly RecordClass[],
  {
    by: value,
    first = "lowest",
  }: { by: (row: RecordClass) => number | null; first?: "lowest" | "highest" },
): RecordClass[] {
  const sign = first === "lowest" ? 1 : -1;
  const weight = (row: RecordClass): number => {
    const own = value(row);
    return own === null ? Number.MAX_VALUE : own * sign;
  };
  return rows.toSorted((left, right) => weight(left) - weight(right));
}

export const unconfirmedOf = (row: RecordClass): number => row.calls.due - row.calls.confirmed;

/** The average of a unit over every graded student, whatever the class. */
export function unitAverage(data: TeacherRecord, phase: string): number | null {
  const units = data.classes.flatMap((row) =>
    row.phases.flatMap((unit) =>
      unit.phase === phase && unit.average !== null
        ? [{ sum: unit.average * unit.assessed, assessed: unit.assessed }]
        : [],
    ),
  );
  const assessed = units.reduce((sum, unit) => sum + unit.assessed, 0);
  return assessed > 0 ? units.reduce((sum, unit) => sum + unit.sum, 0) / assessed : null;
}

export const overTheLimit = (student: Student): boolean =>
  (student.attendance.percent ?? 0) > ABSENCE_LIMIT;

export function mostAbsent(data: TeacherRecord, count: number): Student[] {
  return data.students
    .filter((student) => (student.attendance.percent ?? 0) > 0)
    .toSorted(
      (left, right) =>
        (right.attendance.percent ?? 0) - (left.attendance.percent ?? 0) ||
        left.name.localeCompare(right.name, "pt-BR"),
    )
    .slice(0, count);
}
