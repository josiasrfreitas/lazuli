import type { CellValue, ColumnType } from "./spec";

/* pt-BR formatting of block values by column type. Money is in reais, percent is 0–100. */

const money = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 0,
});
const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 1,
  minimumFractionDigits: 1,
});
const monthShort = new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" });
const monthLong = new Intl.DateTimeFormat("pt-BR", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const MONTH_PATTERN = /^\d{4}-\d{2}$/u;
const YEAR_START = 2;
const YEAR_END = 4;

function isMonth(value: CellValue): value is string {
  return typeof value === "string" && MONTH_PATTERN.test(value);
}

/** `dez/26` for an axis tick; other values unchanged. */
export function tick(value: CellValue): string {
  if (!isMonth(value)) return String(value ?? "");
  const month = monthShort.format(new Date(`${value}-01`)).replace(".", "");
  return `${month}/${value.slice(YEAR_START, YEAR_END)}`;
}

/** A value as a cell or a tooltip shows it. */
export function formatValue(input: { value: CellValue; type: ColumnType }): string {
  const { value, type } = input;
  if (value === null) return "—";
  if (typeof value === "string")
    return type === "date" && isMonth(value) ? monthLong.format(new Date(`${value}-01`)) : value;
  if (type === "money") return money.format(value);
  if (type === "percent") return `${percent.format(value)}%`;
  return integer.format(value);
}

/** A value as an axis shows it: compact money, percent without decimals. */
export function formatAxis(input: { value: number; type: ColumnType }): string {
  if (input.type === "money") return compact.format(input.value);
  if (input.type === "percent") return `${Math.round(input.value)}%`;
  return integer.format(input.value);
}
