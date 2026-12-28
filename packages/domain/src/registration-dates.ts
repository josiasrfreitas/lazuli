/** Both days inclusive. */
export type Term = { id: string; start: string; end: string };
export type Dates = { start: string | null; end: string | null };
/** "endedOn" is the day somebody left or a contract was terminated. */
type Recorded = { startsOn: string | null; endsOn: string | null; endedOn: string | null };

const DAY_MILLISECONDS = 86_400_000;
const ISO_DATE_LENGTH = 10;
const dayBefore = (day: string): string =>
  new Date(Date.parse(day) - DAY_MILLISECONDS).toISOString().slice(0, ISO_DATE_LENGTH);

/**
 * The last day that counts, as in the rest of the system: a semester and an agreed term include
 * their last day, while on the day of an exit or a termination the student is already out.
 */
export function lastDay({ endsOn, endedOn }: Omit<Recorded, "startsOn">): string | null {
  if (!endedOn) return endsOn;
  const before = dayBefore(endedOn);
  return endsOn && endsOn < before ? endsOn : before;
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
