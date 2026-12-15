import { studentHealthLevel } from "@lazuli/domain";
import { PASS } from "~/features/assessments/shared";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import {
  cohortText,
  lessonMoment,
  type NextLesson,
  type RecordClass,
  type TeacherRecord,
} from "./format";

/** Above this share of missed minutes, or below PASS, a number asks for attention. */
export const ABSENCE_LIMIT = 25;
const HEALTHY_FROM = 80;
type NextLessonsData = { today: string; byClass: NextLesson[] };

export type ClassView = {
  row: RecordClass;
  cohort: string;
  /** Sortable moment of the next lesson, and the same in words. */
  nextAt: string | null;
  nextText: string;
  unconfirmed: number;
  toFollowUp: number;
};

export const CLASS_ORDERS = {
  next: copyPt.nextLesson,
  attention: copyPt.needsAttentionFirst,
  stage: copyPt.stage,
  score: copyPt.minorScore,
  grades: copyPt.lowestAverageFirst,
  absence: copyPt.mostAbsences,
} as const;
export type ClassOrder = keyof typeof CLASS_ORDERS;
export const CLASS_ORDER_IDS: ClassOrder[] = [
  "next",
  "attention",
  "stage",
  "score",
  "grades",
  "absence",
];
export const CLASS_TYPES = ["REGULAR", "PERSONALIZED", "VIP"] as const;
export type ClassFilters = { type: (typeof CLASS_TYPES)[number] | null; attention: boolean };

export const hasNumbers = (row: RecordClass): boolean =>
  row.score !== null || row.grades !== null || row.attendance.percent !== null;

export function classViews(record: TeacherRecord, next: NextLessonsData | undefined): ClassView[] {
  const care = new Set(record.attention.students.map(({ id }) => id));
  return record.classes.map((row) => {
    const lesson = next?.byClass.find(({ classId }) => classId === row.id);
    return {
      row,
      cohort: cohortText(row, record.students),
      nextAt: lesson ? `${lesson.date}T${lesson.startTime}` : null,
      nextText: lesson && next ? lessonMoment(lesson, next.today) : copyPt.noLessonScheduled,
      unconfirmed: row.calls.due - row.calls.confirmed,
      toFollowUp: row.studentIds.filter((id) => care.has(id)).length,
    };
  });
}

export const filterClasses = (views: ClassView[], filters: ClassFilters): ClassView[] =>
  views.filter(
    ({ row, toFollowUp }) =>
      (!filters.type || row.scheduleType === filters.type) &&
      (!filters.attention || toFollowUp > 0),
  );

/** What is missing always comes last, whatever the order. */
export function orderClasses(views: ClassView[], order: ClassOrder): ClassView[] {
  const byStage = (left: ClassView, right: ClassView): number =>
    stageOf(left).localeCompare(stageOf(right), "pt-BR", { numeric: true });
  if (order === "stage") return views.toSorted(byStage);
  if (order === "next")
    return views.toSorted(
      (left, right) =>
        (left.nextAt ?? "9").localeCompare(right.nextAt ?? "9") || byStage(left, right),
    );
  return views.toSorted(
    (left, right) => rank(left, order) - rank(right, order) || byStage(left, right),
  );
}

const stageOf = ({ row }: ClassView): string => row.stages.join(", ");

const CALL_WEIGHT = 100;
const ALERT_WEIGHT = 10;
/** Lower comes first. */
function rank({ row, unconfirmed, toFollowUp }: ClassView, order: ClassOrder): number {
  if (order === "score") return row.score ?? Infinity;
  if (order === "grades") return row.grades ?? Infinity;
  if (order === "absence")
    return row.attendance.percent === null ? Number.MAX_VALUE : -row.attendance.percent;
  const alerts = Object.values(classAlerts(row)).filter(Boolean).length;
  return -(unconfirmed * CALL_WEIGHT + alerts * ALERT_WEIGHT + toFollowUp);
}

/** Why each number asks for attention, in words; undefined when it does not. */
export function classAlerts(row: RecordClass): {
  score: string | undefined;
  grades: string | undefined;
  absence: string | undefined;
} {
  const level = studentHealthLevel(row.score);
  return {
    score:
      level === "ATTENTION" || level === "PRIORITY"
        ? formatMessage(copyPt.formatBelowValue, HEALTHY_FROM)
        : undefined,
    grades:
      row.grades !== null && row.grades < PASS
        ? formatMessage(copyPt.formatBelowValue, PASS)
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
