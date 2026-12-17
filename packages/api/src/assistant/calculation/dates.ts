import { CalculationError } from "../codes.js";
const invalidDate = "Data inválida. Use uma data ISO.";
const calendar = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const width = 10;
export function civilDate(value: string): string {
  const prefix = value.slice(0, width);
  const date = new Date(prefix);
  if (!Number.isFinite(date.getTime()) || !date.toISOString().startsWith(prefix))
    throw new CalculationError("calc_date", invalidDate);
  if (value.length === width) return value;
  if (!/(?:Z|[+-]\d\d:?\d\d)$/iu.test(value)) throw new CalculationError("calc_date", invalidDate);
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime())) throw new CalculationError("calc_date", invalidDate);
  return calendar.format(instant);
}
export function shiftDay(value: string, offset: number): string {
  const date = new Date(civilDate(value));
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, width);
}

export function businessValue<T>(value: T): T | string {
  return typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:?\d{2})$/iu.test(value)
    ? civilDate(value)
    : value;
}
