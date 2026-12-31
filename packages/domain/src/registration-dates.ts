/** Both days inclusive. */
export type Term = { id: string; start: string; end: string };
export type Dates = { start: string | null; end: string | null };
/** "endedOn" is the day somebody left or a contract was terminated. */
type Recorded = { startsOn: string | null; endsOn: string | null; endedOn: string | null };

const DAY_MILLISECONDS = 86_400_000;
const ISO_DATE_LENGTH = 10;
const daysAway = (day: string, days: number): string =>
  new Date(Date.parse(day) + days * DAY_MILLISECONDS).toISOString().slice(0, ISO_DATE_LENGTH);
export const dayBefore = (day: string): string => daysAway(day, -1);
export const dayAfter = (day: string): string => daysAway(day, 1);

/**
 * The last day that counts, as in the rest of the system: a semester and an agreed term include
 * their last day, while on the day of an exit or a termination the student is already out.
 */
export function lastDay({ endsOn, endedOn }: Omit<Recorded, "startsOn">): string | null {
  if (!endedOn) return endsOn;
  const before = dayBefore(endedOn);
  return endsOn && endsOn < before ? endsOn : before;
}

type Span = { start: string; end: string; endedOn: string | null };
export const lastDayIn = ({ end, endedOn }: Span): string =>
  lastDay({ endsOn: end, endedOn }) ?? end;
/** The one that goes the furthest, which the next comes after. */
export const furthest = <T extends Span>(rows: readonly T[]): T | undefined =>
  rows.toSorted((one, other) => lastDayIn(other).localeCompare(lastDayIn(one)))[0];

type Period = Pick<Span, "start" | "end">;
function daysShared({ start, end }: Period, other: Span): number {
  const last = lastDayIn(other);
  const [from, to] = [start > other.start ? start : other.start, end < last ? end : last];
  return Math.max(0, (Date.parse(to) - Date.parse(from)) / DAY_MILLISECONDS + 1);
}
/**
 * A student has one enrollment at a time, so this is the one a period may not have a day in common
 * with. Correcting one that already crosses another is free while it goes no further into it.
 */
export const crossedBy = <T extends Span>(change: Change, others: readonly T[]): T | undefined =>
  furthest(allCrossedBy(change, others));
type Change = { before: Period | null; after: Period };
/** All of them, for whoever has to say the first one in the way. */
export const allCrossedBy = <T extends Span>(
  { before, after }: Change,
  others: readonly T[],
): T[] => others.filter((row) => daysShared(after, row) > (before ? daysShared(before, row) : 0));
/** The first day after this one that no other holds. */
export function freeAfter(row: Span, others: readonly Span[]): string {
  const day = dayAfter(lastDayIn(row));
  const next = others.find((other) => other.start <= day && day <= lastDayIn(other));
  return next ? freeAfter(next, others) : day;
}
/** Where what goes on from the last enrollment begins. */
export function afterLast(rows: readonly Span[]): string | null {
  const last = furthest(rows);
  return last ? dayAfter(lastDayIn(last)) : null;
}

export const isReversed = ({ startsOn, endsOn }: Recorded): boolean =>
  startsOn !== null && endsOn !== null && endsOn < startsOn;

export const isDated = (dates: Dates): dates is { start: string; end: string } =>
  dates.start !== null && dates.end !== null;

export const overlap = (left: Term, right: Term): boolean =>
  left.start <= right.end && left.end >= right.start;

/**
 * One begins on the last day of the other: it comes after, not beside. A six-month contract ends
 * on the day of the month it began, which is when the next semester and the renewal begin.
 */
export const follows = (next: Dates, before: Dates): boolean =>
  before.start !== null &&
  before.end !== null &&
  before.start < before.end &&
  next.start === before.end;

/** A missing date could be any date. */
export const mayOverlap = (left: Dates, right: Dates): boolean =>
  (!left.start || !right.end || left.start <= right.end) &&
  (!left.end || !right.start || left.end >= right.start);
