/** Runs in plain Node as well, from infra/deploy, so it imports nothing that needs a build. */
export type SemesterDates = { id: string; name: string; start: string; end: string };
export type RegistrationSpan = {
  /** Null while its contract does not say when it is. */
  start: string | null;
  end: string | null;
  /** The semesters of its classes. */
  classSemesterIds: readonly string[];
};

const DAY_MS = 86_400_000;
/** A class kept for a few days around a renewal belongs to the other registration. */
const LEAST_DAYS_IN_CLASS = 30;
const HALF = 2;

const daysIn = (start: string, end: string): number =>
  Math.max(0, Math.round((Date.parse(end) - Date.parse(start)) / DAY_MS) + 1);
const later = (left: string, right: string): string => (left > right ? left : right);
const sooner = (left: string, right: string): string => (left < right ? left : right);

/** On the day it ended the student was already out. */
export function lastDayOf({ end, endedOn }: { end: string; endedOn?: string | null }): string {
  if (!endedOn) return end;
  return sooner(end, new Date(Date.parse(endedOn) - DAY_MS).toISOString().slice(0, end.length));
}

/**
 * The semesters of a registration, oldest first: the ones it has at least half of, and the ones of
 * its classes that it is in for a month. A contract signed in December is of the semester that
 * starts in January, and one that is paid until 31/01 is not of the next.
 */
export function semestersOf<Semester extends SemesterDates>(
  { start, end, classSemesterIds }: RegistrationSpan,
  semesters: readonly Semester[],
): Semester[] {
  const ordered = semesters.toSorted((left, right) => left.start.localeCompare(right.start));
  const ofClasses = ordered.filter(({ id }) => classSemesterIds.includes(id));
  if (start === null || end === null) return ofClasses;
  const own = ordered.filter((semester) => {
    const shared = daysIn(later(start, semester.start), sooner(end, semester.end));
    return (
      shared * HALF >= daysIn(semester.start, semester.end) ||
      (ofClasses.includes(semester) && shared >= LEAST_DAYS_IN_CLASS)
    );
  });
  if (own.length > 0) return own;
  if (ofClasses.length > 0) return ofClasses;
  // Too short for any: the first one it reaches.
  const reached = ordered.find((semester) => semester.end >= start && semester.start <= end);
  return reached ? [reached] : [];
}

const YEAR_END = 4;
/** As the school's own calendar goes, for the years nobody registered. */
const HALVES = [
  { half: 1, from: "01-17", to: "06-19" },
  { half: 2, from: "07-18", to: "12-18" },
];
/** By the calendar of the school, every semester of the years a period goes through. */
function assumedSemesters({ start, end }: { start: string; end: string }): SemesterDates[] {
  const [first, last] = [start, later(start, end)].map((day) => Number(day.slice(0, YEAR_END)));
  const years = Array.from({ length: last! - first! + 1 }, (_year, index) => first! + index);
  return years.flatMap((year) =>
    HALVES.map(({ half, from, to }) => {
      const name = `${year}.${half}`;
      return { id: name, name, start: `${year}-${from}`, end: `${year}-${to}` };
    }),
  );
}

/**
 * The semesters of a registration, oldest first, with the ones the school will only register later:
 * a contract of a whole year goes past the last one on record. `recorded` is false for those.
 */
export function semestersWithComing(
  span: RegistrationSpan,
  semesters: readonly SemesterDates[],
): (SemesterDates & { recorded: boolean })[] {
  const recorded = semesters.map((semester) => ({ ...semester, recorded: true }));
  const newest = recorded.toSorted((left, right) => left.start.localeCompare(right.start)).at(-1);
  if (!newest || span.start === null || span.end === null) return semestersOf(span, recorded);
  const names = new Set(recorded.map(({ name }) => name));
  const coming = assumedSemesters({ start: span.start, end: span.end })
    .filter(({ name, start }) => start > newest.start && !names.has(name))
    .map((semester) => ({ ...semester, recorded: false }));
  return semestersOf(span, [...recorded, ...coming]);
}

/** The names of the semesters of a period from before the school registered any. */
export function assumedSemesterNames(period: { start: string; end: string }): string[] {
  const names = semestersOf({ ...period, classSemesterIds: [] }, assumedSemesters(period)).map(
    ({ name }) => name,
  );
  return names.length > 0 ? names : [nameOfDay(period.start)];
}
const JULY = "07";
const nameOfDay = (day: string): string =>
  `${day.slice(0, YEAR_END)}.${day.slice(YEAR_END + 1) < JULY ? 1 : 2}`;
