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
