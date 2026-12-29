const ISO_LENGTH = 10;
const MONTHS = 12;
const DAY_MS = 86_400_000;
const SECOND_SEMESTER = 7;
const YEAR_END = 4;
const MONTH_START = 5;
const MONTH_END = 7;
const DAY_START = 8;

export function yearOf(iso: string): number {
  return Number(iso.slice(0, YEAR_END));
}
/** 1 to 12. */
export function monthOf(iso: string): number {
  return Number(iso.slice(MONTH_START, MONTH_END));
}
export function dayOf(iso: string): number {
  return Number(iso.slice(DAY_START, ISO_LENGTH));
}
export function monthKey(iso: string): string {
  return iso.slice(0, MONTH_END);
}

/**
 * The same day in another month, or the one it is told; 30 becomes 28 in February instead of
 * spilling into March.
 */
export function addMonths(
  iso: string,
  by: number | { months: number; day?: number | undefined },
): string {
  const { months: count, day = dayOf(iso) } = typeof by === "number" ? { months: by } : by;
  const index = yearOf(iso) * MONTHS + monthOf(iso) - 1 + count;
  const [year, month] = [Math.floor(index / MONTHS), index % MONTHS];
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(day, last))).toISOString().slice(0, ISO_LENGTH);
}
const LONGEST_MONTH = 31;
/** Whether the date is where this day falls in its month: the 31st is on 28/02 and on 30/04. */
export function fallsOn(iso: string, day: number): boolean {
  return addMonths(iso, { months: 0, day }) === iso;
}
/** The day an end follows: the one a short month held back, or the last of the month. */
export function dayOfEnd({
  end,
  endOfDay,
}: {
  end: string;
  endOfDay?: number | undefined;
}): number {
  if (endOfDay !== undefined && fallsOn(end, endOfDay)) return endOfDay;
  return fallsOn(end, LONGEST_MONTH) ? LONGEST_MONTH : dayOf(end);
}
/** Whether the date has to remember the day it should be on; the last of a month tells it alone. */
export const holdsBack = (iso: string, day: number): boolean =>
  dayOf(iso) < day && !(day === LONGEST_MONTH && fallsOn(iso, LONGEST_MONTH));
export function monthsBetween(from: string, to: string): number {
  return (yearOf(to) - yearOf(from)) * MONTHS + monthOf(to) - monthOf(from);
}
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}
export function addDays(iso: string, days: number): string {
  return new Date(Date.parse(iso) + days * DAY_MS).toISOString().slice(0, ISO_LENGTH);
}
export function semesterOf(iso: string): string {
  return `${yearOf(iso)}.${monthOf(iso) < SECOND_SEMESTER ? 1 : 2}`;
}
/**
 * The last day that still counts as on time. It is the only place that knows it: whether a weekend
 * waits for Monday is up to the school.
 */
export function lastOnTime(due: string): string {
  return due;
}
const SATURDAY = 6;
/**
 * Due on a weekend and paid up to the Monday after it. It changes no balance: whoever registers
 * the money decides if it counts as on time.
 */
export function isWeekendDelay(due: string, on: string): boolean {
  if (!due || on <= due) return false;
  const weekday = new Date(`${due}T12:00:00Z`).getUTCDay();
  if (weekday !== SATURDAY && weekday !== 0) return false;
  return daysBetween(due, on) <= (weekday === SATURDAY ? 2 : 1);
}
