/**
 * Plain-language conflicts for the individual trial: what blocks the chosen time, and which
 * teachers have no class then. Pure, so the dialog and its tests share one rule.
 */
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";

export type ConflictRange = { date: string; startTime: string; endTime: string };
export type ConflictMeeting = ConflictRange & {
  className: string;
  teacherId: string | null;
  teacherName: string | null;
};
export type ConflictBusy = ConflictRange & { label: string };
export type TeacherOption = { id: string; label: string };

export type TeacherAvailability = {
  /** Teachers with no class overlapping the range, in list order. */
  free: TeacherOption[];
  /** How many listed teachers have a class in the range. */
  busy: number;
};

export function overlaps(item: ConflictRange, range: ConflictRange): boolean {
  return (
    item.date === range.date && item.startTime < range.endTime && range.startTime < item.endTime
  );
}

/** Teachers without a class in `range`; appointments of other teachers are checked on selection. */
export function teacherAvailability(
  range: ConflictRange,
  { teachers, meetings }: { teachers: TeacherOption[]; meetings: ConflictMeeting[] },
): TeacherAvailability {
  const busyIds = new Set(
    meetings.filter((row) => row.teacherId && overlaps(row, range)).map((row) => row.teacherId),
  );
  const free = teachers.filter((teacher) => !busyIds.has(teacher.id));
  return { free, busy: teachers.length - free.length };
}

const LEAD_BUSY: Record<string, string> = {
  "Nivelamento do lead": copyPt.trialConflictLeadPlacement,
  "Experimental do lead": copyPt.trialConflictLeadTrial,
};

/** Sentence for a blocked time with the chosen teacher, naming who and what. */
export function teacherConflictMessage(
  range: ConflictRange,
  {
    teacherName,
    meetings,
    teacherBusy,
    leadBusy,
  }: {
    teacherName: string;
    meetings: ConflictMeeting[];
    teacherBusy: ConflictBusy[];
    leadBusy: ConflictBusy[];
  },
): string | undefined {
  const lead = leadBusy.find((row) => overlaps(row, range));
  if (lead) return LEAD_BUSY[lead.label] ?? lead.label;
  const lesson = meetings.find((row) => overlaps(row, range));
  if (lesson)
    return formatMessage(
      copyPt.trialConflictTeacherLesson,
      teacherName,
      lesson.className,
      lesson.startTime,
      lesson.endTime,
    );
  const busy = teacherBusy.find((row) => overlaps(row, range));
  if (busy)
    return formatMessage(
      busy.label === "Experimental individual"
        ? copyPt.trialConflictTeacherTrial
        : copyPt.trialConflictTeacherAppointment,
      teacherName,
      busy.startTime,
      busy.endTime,
    );
  return undefined;
}
