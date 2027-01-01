const ISO_LENGTH = 10;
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
