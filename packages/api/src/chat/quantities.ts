import { additive, population } from "./metric-policy.js";
import { Prisma } from "@lazuli/db/prisma";
import type { Evidence } from "./evidence.js";

export type CellSource = { value: string; detail: string; start: number };
export type Sources = Map<string, Evidence>;
type Cell = {
  number: Prisma.Decimal;
  unit: string;
  key: string;
  additive: boolean;
  population: string;
  name: string;
  group: string;
  detail: string;
};
export type Quantity = { value: string; detail: string; cells: Cell[] };
const hundred = 100;
const thousand = 1000;
const two = 2;
const operations = new Map([
  ["sum", "Soma"],
  ["diff", "Diferença"],
  ["share", "Proporção"],
  ["variation", "Variação"],
  ["min", "Mínimo"],
  ["max", "Máximo"],
  ["count", "Contagem"],
  ["cell", "Valor"],
]);
function period(item: Evidence): string {
  return [
    ...new Set(
      (item.origins ?? [item.request]).map(({ period: dates }) =>
        dates ? dates.from + " a " + dates.to : "Base sem filtro de período em " + item.today,
      ),
    ),
  ].join(" · ");
}
function cell(key: string, sources: Sources): Cell {
  const match = /^(h?[1-9]\d*):(\d+|total):([a-z_][a-z0-9_.]*)$/u.exec(key);
  if (!match) throw new Error("Referência inválida");
  const [, id, index, name] = match;
  const item = sources.get(id!);
  const field = item?.fields.find((entry) => entry.name === name);
  if (!item || !field) throw new Error("Medida indisponível");
  const row = index === "total" ? item.totals : item.rows[Number(index)];
  const value = row?.[field.name];
  if (!row || typeof value !== "number" || !Number.isFinite(value))
    throw new Error("Célula indisponível");
  const { group, detail } = describe(item, { index: index!, row, field });
  return {
    number: new Prisma.Decimal(value),
    unit: field.unit,
    key,
    additive: additive(item, field),
    population: population(item, field),
    name: field.name,
    group,
    detail,
  };
}
function describe(
  item: Evidence,
  {
    index,
    row,
    field,
  }: { index: string; row: Evidence["rows"][number]; field: Evidence["fields"][number] },
): { group: string; detail: string } {
  const group =
    index === "total"
      ? "Total"
      : item.axes.map((axis) => axis.label + " " + String(row[axis.name] ?? "—")).join(", ");
  const filters = (item.origins ?? [item.request])
    .flatMap((origin) =>
      origin.filters.map((filter) => ({ column: filter.column, value: filter.value })),
    )
    .map((filter) => filter.column + " = " + filter.value)
    .join(", ");
  const detail = [
    field.label,
    group || "Escola",
    period(item),
    field.scope,
    filters || "Sem filtros",
  ].join(" · ");
  return { group, detail };
}
function inputs(raw: string, sources: Sources): Cell[] {
  const parts = raw.split(",");
  const cells = parts.flatMap((part) => {
    const wildcard = /^(h?[1-9]\d*):\*:([a-z_][a-z0-9_.]*)$/u.exec(part);
    if (!wildcard) return [cell(part, sources)];
    if (parts.length !== 1) throw new Error("Intervalo inválido");
    const item = sources.get(wildcard[1]!);
    if (!item) throw new Error("Leitura indisponível");
    return item.rows.map((_row, index) =>
      cell(wildcard[1] + ":" + index + ":" + wildcard[2], sources),
    );
  });
  if (cells.length === 0 || new Set(cells.map((entry) => entry.key)).size !== cells.length)
    throw new Error("Células inválidas");
  if (cells.some((entry) => entry.unit !== cells[0]!.unit)) throw new Error("Unidades distintas");
  return cells;
}
function calculate(op: string, cells: Cell[]): Prisma.Decimal {
  if (op === "sum" && cells.some((entry) => !entry.additive || entry.name !== cells[0]!.name))
    throw new Error("Medidas não aditivas");
  if (op !== "count" && cells.some((entry) => entry.population !== cells[0]!.population))
    throw new Error("Populações diferentes");
  const values = cells.map((entry) => entry.number);
  return arithmetic(op, values);
}
export function arithmetic(op: string, values: Prisma.Decimal[]): Prisma.Decimal {
  if (op === "count") return new Prisma.Decimal(values.length);
  if (op === "sum") return Prisma.Decimal.sum(...values);
  if (op === "min") return Prisma.Decimal.min(...values);
  if (op === "max") return Prisma.Decimal.max(...values);
  return binary(op, values);
}
function binary(op: string, values: Prisma.Decimal[]): Prisma.Decimal {
  const [left, right] = values;
  if (op === "cell" && values.length === 1) return left!;
  if (op === "cell") throw new Error("Referência múltipla");
  if (values.length !== two || !right || !left) throw new Error("Operandos inválidos");
  if (op === "diff") return left.minus(right);
  if (right.isZero()) throw new Error("Base nula");
  return (op === "variation" ? left.minus(right) : left).times(hundred).div(right);
}
function format(number: Prisma.Decimal, { unit, style }: { unit: string; style: string }): string {
  const scaled = style === "mil" ? number.div(thousand) : number;
  let digits = two;
  if (style === "mil") digits = 0;
  if (style === "decimal") digits = 1;
  const amount = scaled.toDecimalPlaces(digits, Prisma.Decimal.ROUND_HALF_UP);
  const formatted = amount.toNumber().toLocaleString("pt-BR", { maximumFractionDigits: digits });
  return (
    (unit === "money" ? "R$ " : "") +
    formatted +
    (style === "mil" ? " mil" : "") +
    (unit === "ratio" ? "%" : "")
  );
}
export function resolveQuantity(body: string, sources: Sources): Quantity {
  const match = /^(?:([a-z]+)\(([^()|]+)\)|([^()|]+))(?:\|(mil|decimal))?$/u.exec(body);
  if (!match) throw new Error("Número inválido");
  const op = match[1] ?? "cell";
  const description = operations.get(op);
  if (!description) throw new Error("Operação inválida");
  const cells = inputs((match[2] ?? match[3])!, sources);
  let unit = cells[0]!.unit;
  if (op === "count") unit = "count";
  if (["share", "variation"].includes(op)) unit = "ratio";
  const value = format(calculate(op, cells), { unit, style: match[4] ?? "" });
  return {
    value,
    cells,
    detail: description + " · " + cells.map((entry) => entry.detail).join(" + "),
  };
}
