import type { RouterOutputs } from "@lazuli/api";
import { formatClassScheduleType } from "@lazuli/domain";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { shiftDay } from "../format";

export type TeacherRecord = RouterOutputs["teachers"]["metrics"];
export type RecordClass = TeacherRecord["classes"][number];
export type NextLesson = RouterOutputs["teachers"]["nextLessons"]["upcoming"][number];
/** What a piece needs from its query; a tRPC query result fits as it is. */
export type Read<Data> = { data: Data | undefined; isError: boolean; refetch: () => void };

export const WEEKDAYS: readonly [RecordClass["schedule"][number]["weekday"], string][] = [
  ["MONDAY", copyPt.monday],
  ["TUESDAY", copyPt.tuesday],
  ["WEDNESDAY", copyPt.wednesday],
  ["THURSDAY", copyPt.thursday],
  ["FRIDAY", copyPt.friday],
  ["SATURDAY", copyPt.saturday],
  ["SUNDAY", copyPt.sunday],
];
const TIME_START = 11;
const TIME_END = 16;
const listed = new Intl.ListFormat("pt-BR", { type: "conjunction" });
const shortWeekday = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" });

export const joined = (items: readonly string[]): string => listed.format(items);
export const sentence = (text: string): string =>
  text.charAt(0).toLocaleUpperCase("pt-BR") + text.slice(1);
const clock = (time: Date): string => time.toISOString().slice(TIME_START, TIME_END);

/** "15/12" from a civil date. */
export function shortDate(date: string): string {
  const [, month, day] = date.split("-");
  return `${day}/${month}`;
}

/** "Terça e quinta, 19:00 às 20:30": days that share a time are said together. */
export function scheduleText(slots: RecordClass["schedule"]): string {
  const times = new Map<string, { days: string[]; start: string; end: string }>();
  for (const [weekday, label] of WEEKDAYS) {
    for (const slot of slots.filter((row) => row.weekday === weekday)) {
      const [start, end] = [clock(slot.startTime), clock(slot.endTime)];
      const group = times.get(`${start}-${end}`) ?? { days: [], start, end };
      group.days.push(label.toLocaleLowerCase("pt-BR"));
      times.set(`${start}-${end}`, group);
    }
  }
  return sentence(
    [...times.values()]
      .map(({ days, start, end }) =>
        formatMessage(copyPt.formatScheduleRange, joined(days), start, end),
      )
      .join("; "),
  );
}

/** "Hoje, 19:00", "Amanhã, 19:00" or "Sáb 19/12, 10:00". */
export function lessonMoment(
  { date, startTime }: Pick<NextLesson, "date" | "startTime">,
  today: string,
): string {
  if (date === today) return formatMessage(copyPt.formatTodayAt, startTime);
  if (date === shiftDay(today, 1)) return formatMessage(copyPt.formatTomorrowAt, startTime);
  const weekday = shortWeekday.format(new Date(`${date}T00:00:00Z`)).replace(".", "");
  return `${sentence(weekday)} ${shortDate(date)}, ${startTime}`;
}

/** The stage names a class. A group with one stage per student is named by its type instead. */
export function className(row: Pick<RecordClass, "stages" | "scheduleType">): string {
  const [first] = row.stages;
  if (first && row.stages.length === 1) return first;
  return row.scheduleType === "REGULAR"
    ? copyPt.noStage
    : formatClassScheduleType(row.scheduleType);
}

export function firstAndLast(name: string): string {
  const words = name.trim().split(/\s+/u);
  return words.length > 1 ? `${words[0]} ${words.at(-1)}` : name;
}

const MAX_NAMED = 2;
const MINUTES_PER_HOUR = 60;

export const studentCount = (count: number): string =>
  formatMessage(count === 1 ? copyPt.formatStudentCount : copyPt.formatStudents, count);

/** One or two students are named; more are counted. */
export function cohortText(
  row: Pick<RecordClass, "studentIds" | "studentCount">,
  students: TeacherRecord["students"],
): string {
  if (row.studentCount > MAX_NAMED || row.studentCount === 0) return studentCount(row.studentCount);
  return joined(
    students.filter(({ id }) => row.studentIds.includes(id)).map(({ name }) => firstAndLast(name)),
  );
}

export const decimal = (value: number): string =>
  value.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
export const hoursText = (minutes: number): string =>
  formatMessage(copyPt.formatHours, decimal(minutes / MINUTES_PER_HOUR));
export const whole = (value: number): string => String(Math.round(value));
export const percent = (value: number): string => `${Math.round(value)}%`;

/** The heading of a class: its stage, or how many stages a personalized group holds. */
export function classTitle(row: Pick<RecordClass, "stages" | "scheduleType">): string {
  return row.stages.length > 1
    ? formatMessage(copyPt.formatStageCount, row.stages.length)
    : className(row);
}

/** A class page at one place of it, with the way back to the record. */
export function classHref(id: string, query: Record<string, string>): string {
  return `/turmas/${id}?${new URLSearchParams(query).toString()}`;
}

/** "Seg 14/12" from a civil date. */
export const shortLessonDate = (date: string): string =>
  `${sentence(shortWeekday.format(new Date(`${date}T00:00:00Z`)).replace(".", ""))} ${shortDate(date)}`;
