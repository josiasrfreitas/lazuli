const ISO_LENGTH = 10;
const YEAR_END = 4;
const MONTH_START = 5;
const DAY_START = 8;
const MONTH_END = 7;
const DAY_MS = 86_400_000;

/** Stored civil date, independent of the time zone used to display an instant. */
export function toDateOnly(value: Date | string): string {
  return (value instanceof Date ? value.toISOString() : value).slice(0, ISO_LENGTH);
}

export function monthKey(iso: string): string {
  return iso.slice(0, MONTH_END);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}
export function addDays(iso: string, days: number): string {
  return toDateOnly(new Date(Date.parse(iso) + days * DAY_MS));
}

/** Clamp to the target month without losing an agreed day after a short month. */
export function addCalendarMonths(
  iso: string,
  by: number | { months: number; day?: number | undefined },
): string {
  const { months, day = Number(iso.slice(DAY_START, ISO_LENGTH)) } =
    typeof by === "number" ? { months: by } : by;
  const year = Number(iso.slice(0, YEAR_END));
  const monthIndex = Number(iso.slice(MONTH_START, MONTH_END)) - 1;
  const end = new Date(0);
  // Day zero of the following month also handles year changes and years 0000–0099.
  end.setUTCFullYear(year, monthIndex + months + 1, 0);
  const targetYear = String(end.getUTCFullYear()).padStart(YEAR_END, "0");
  const targetMonth = String(end.getUTCMonth() + 1).padStart(2, "0");
  const targetDay = String(Math.min(day, end.getUTCDate())).padStart(2, "0");
  return `${targetYear}-${targetMonth}-${targetDay}`;
}
