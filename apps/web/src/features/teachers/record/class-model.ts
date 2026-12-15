import { studentHealthLevel } from "@lazuli/domain";
import { PASS } from "~/features/assessments/shared";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import {
  decimal,
  lessonMoment,
  percent,
  type NextLesson,
  type RecordClass,
  type TeacherRecord,
} from "./format";

/** Above this share of missed minutes, or below PASS, a number asks for attention. */
export const ABSENCE_LIMIT = 25;
export const HEALTHY_FROM = 80;
const FULL = 100;
type NextLessonsData = { today: string; byClass: NextLesson[] };
type Student = TeacherRecord["students"][number];

/** One student inside one class: the score is the student's, the presence is of this class. */
export type ClassStudent = {
  id: string;
  name: string;
  score: number | null;
  level: Student["level"];
  /** Why this student asks for attention; empty when nothing stands out. */
  reason: string;
};
export type ClassView = {
  row: RecordClass;
  /** Sortable moment of the next lesson, and the same in words; null without one. */
  nextAt: string | null;
  nextText: string | null;
  unconfirmed: number;
  toFollowUp: number;
  /** Lowest score first, without score last. */
  students: ClassStudent[];
};

export const hasNumbers = (row: RecordClass): boolean =>
  row.score !== null || row.grades !== null || row.presence.average !== null;

/** The classes by what they ask for; the calm ones by their next lesson. */
export function classViews(record: TeacherRecord, next?: NextLessonsData): ClassView[] {
  const missing = new Set(record.attention.missingGrades.map(({ classId }) => classId));
  const weight = ({ row, unconfirmed, toFollowUp }: ClassView): number =>
    unconfirmed * CALL_WEIGHT + toFollowUp * STUDENT_WEIGHT + (missing.has(row.id) ? 1 : 0);
  return record.classes
    .map((row) => classView(row, { record, next }))
    .toSorted(
      (left, right) =>
        weight(right) - weight(left) ||
        (left.nextAt ?? LAST).localeCompare(right.nextAt ?? LAST) ||
        left.row.id.localeCompare(right.row.id),
    );
}
const CALL_WEIGHT = 100;
const STUDENT_WEIGHT = 10;
const LAST = "9";

function classView(
  row: RecordClass,
  { record, next }: { record: TeacherRecord; next: NextLessonsData | undefined },
): ClassView {
  const lesson = next?.byClass.find(({ classId }) => classId === row.id);
  const students = classStudents(row, record);
  return {
    row,
    nextAt: lesson ? `${lesson.date}T${lesson.startTime}` : null,
    nextText: lesson && next ? lessonMoment(lesson, next.today) : null,
    unconfirmed: row.calls.due - row.calls.confirmed,
    toFollowUp: students.filter((student) => needsFollowUp(student)).length,
    students,
  };
}

export const needsFollowUp = ({ level }: Pick<Student, "level">): boolean =>
  level === "ATTENTION" || level === "PRIORITY";

function classStudents(row: RecordClass, record: TeacherRecord): ClassStudent[] {
  const ids = new Set(row.studentIds);
  const presence = new Map(row.presence.students.map((item) => [item.studentId, item.percent]));
  const loose = new Map(record.attention.students.map((item) => [item.id, item.unaccompanied]));
  return record.students
    .filter(({ id }) => ids.has(id))
    .map((student) => ({
      id: student.id,
      name: student.name,
      score: student.score,
      level: student.level,
      reason: needsFollowUp(student)
        ? reasons(student, {
            presence: presence.get(student.id) ?? null,
            unaccompanied: loose.get(student.id) ?? 0,
          }).join(" · ")
        : "",
    }))
    .toSorted(
      (left, right) =>
        (left.score ?? Infinity) - (right.score ?? Infinity) ||
        left.name.localeCompare(right.name, "pt-BR"),
    );
}

/** What pulled the score down, in words; the score itself when no single number explains it. */
function reasons(
  student: Student,
  { presence, unaccompanied }: { presence: number | null; unaccompanied: number },
): string[] {
  const found: string[] = [];
  if (presence !== null && FULL - presence > ABSENCE_LIMIT)
    found.push(formatMessage(copyPt.formatAbsenceShare, percent(FULL - presence)));
  if (student.grades !== null && student.grades < PASS)
    found.push(formatMessage(copyPt.formatAverageBelowCut, decimal(student.grades), PASS));
  if (unaccompanied > 0)
    found.push(
      formatMessage(
        unaccompanied === 1
          ? copyPt.formatIncidentWithoutIntervention
          : copyPt.formatIncidentsWithoutIntervention,
        unaccompanied,
      ),
    );
  return found.length > 0 ? found : [formatMessage(copyPt.formatScoreBelow, HEALTHY_FROM)];
}

/** Why each number asks for attention, in words; undefined when it does not. */
export function classAlerts(row: RecordClass): {
  score: string | undefined;
  grades: string | undefined;
  presence: string | undefined;
  /** Of the absences in this teacher's lessons, makeups not discounted. */
  absence: string | undefined;
} {
  const below = (limit: number): string => formatMessage(copyPt.formatBelowValue, limit);
  const { average } = row.presence;
  return {
    score: needsFollowUp({ level: studentHealthLevel(row.score) })
      ? below(HEALTHY_FROM)
      : undefined,
    grades: row.grades !== null && row.grades < PASS ? below(PASS) : undefined,
    presence:
      average !== null && average < FULL - ABSENCE_LIMIT
        ? formatMessage(copyPt.formatBelowValue, percent(FULL - ABSENCE_LIMIT))
        : undefined,
    absence:
      (row.attendance.percent ?? 0) > ABSENCE_LIMIT
        ? formatMessage(copyPt.formatAbovePercent, ABSENCE_LIMIT)
        : undefined,
  };
}

export const unconfirmedText = (count: number): string =>
  formatMessage(count === 1 ? copyPt.formatCallUnconfirmed : copyPt.formatCallsUnconfirmed, count);

/** What brings the numbers, and how many lessons already wait for it. */
export function firstNumbersText(record: TeacherRecord): string {
  const due = record.calls.due - record.calls.confirmed;
  if (due === 0) return copyPt.numbersArriveWithTheFirstCall;
  const passed = due === 1 ? copyPt.formatLessonAlreadyPassed : copyPt.formatLessonsAlreadyPassed;
  return `${copyPt.numbersArriveWithTheFirstCall} ${formatMessage(passed, due)}`;
}
