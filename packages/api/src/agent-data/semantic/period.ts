import { sql, type RawBuilder } from "kysely";

export function isDay(value: string): boolean {
  return value.length === "AAAA-MM-DD".length;
}
export function firstDay(value: string): string {
  return isDay(value) ? value : value + "-01";
}
export function lastDay(value: string): RawBuilder<Date> {
  return isDay(value)
    ? sql<Date>`${value}::date`
    : sql<Date>`(${firstDay(value)}::date + interval '1 month - 1 day')::date`;
}

type Period = { from: string; to: string };
export function calendarMonths(period: Period): Period {
  const { from, to } = period;
  if (
    !/^\d{4}-(0[1-9]|1[0-2])-01$/u.test(from) ||
    !/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/u.test(to) ||
    from > to
  )
    return period;
  const end = new Date(to.slice(0, "YYYY-MM".length) + "-01T00:00:00Z");
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  if (end.toISOString().slice(0, to.length) !== to) return period;
  return { from: from.slice(0, "YYYY-MM".length), to: to.slice(0, "YYYY-MM".length) };
}
