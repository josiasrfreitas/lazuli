import { additive, population } from "./metric-policy.js";
import { Prisma } from "@lazuli/db/prisma";
import type { Evidence } from "./evidence.js";

export type CellSource = { value: string; detail: string; start: number };
export type Sources = Map<string, Evidence>;
type Cell = {
  number: Prisma.Decimal;
  unit: string;
  key: string;
  family: string;
  name: string;
  group: string;
  population: string;
  scope: string;
  additive: boolean;
  detail: string;
};
export type Quantity = { label: string; value: string; detail: string; cells: Cell[] };
const maxLabel = 1000;
const hundred = 100;
const thousand = 1000;
const two = 2;
const operations = new Map([
  ["sum", "Soma"],
  ["diff", "Diferença"],
  ["times", "Razão"],
  ["share", "Proporção"],
  ["variation", "Variação"],
  ["min", "Mínimo"],
  ["max", "Máximo"],
  ["count", "Contagem"],
  ["cell", "Valor"],
]);
function period(item: Evidence): string {
  return [
    ...new Set((item.origins ?? [item.request]).map((origin) => formatPeriod(origin, item.today))),
  ].join(" · ");
}
function formatPeriod(request: Evidence["request"], today: string): string {
  const dates = request.period;
  if (!dates) return "base em " + today;
  return dates.from === dates.to ? dates.from : dates.from + " a " + dates.to;
}
function cell(key: string, sources: Sources): Cell {
  const match = /^(h?[1-9]\d*):(\d+|total):([a-z_][a-z0-9_.]*)$/u.exec(key);
  if (!match) throw new Error("Referência inválida");
  const [, id, index, name] = match;
  const item = sources.get(id!);
  const field = item?.fields.find((entry) => entry.name === name);
  if (!item || !field) throw new Error("Medida indisponível");
  const row = index === "total" ? item.totals : item.rows[Number(index)];
  if (!row) throw new Error("Linha indisponível");
  const value = numberAt(row, field.name);
  const { group, detail } = describe(item, { index: index!, row, field });
  return {
    number: new Prisma.Decimal(value),
    unit: field.unit,
    key: id + ":" + (index === "total" ? index : String(Number(index))) + ":" + field.name,
    additive: canSum(item, field),
    family: population(item, field),
    name: field.name,
    group,
    population: group ? detail.replace(group, "grupos retornados") : detail,
    scope: field.scope,
    detail,
  };
}
const statusLabels = new Map([
  ["OVERDUE", "em atraso"],
  ["PAID", "pagas"],
  ["UPCOMING", "a vencer"],
  ["DUE_THIS_MONTH", "a vencer neste mês"],
]);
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
  const filters = filterLabel(item);
  const detail = [
    field.label,
    item.omitted && index !== "total" ? "recorte limitado a " + item.rows.length + " grupos" : "",
    group,
    period(item),
    filters,
  ]
    .filter(Boolean)
    .join(" · ");
  return { group, detail };
}
function filterLabel(item: Evidence): string {
  return (item.origins ?? [item.request])
    .flatMap((origin) =>
      origin.filters.map((filter) => ({ column: filter.column, value: filter.value })),
    )
    .map((filter) => {
      if (filter.column === "dias_abertos") return "mais de " + filter.value + " dias em aberto";
      if (filter.column === "situacao")
        return statusLabels.get(String(filter.value)) ?? String(filter.value);
      return filter.column.replaceAll("_", " ") + " = " + filter.value;
    })
    .join(", ");
}
export function cutLabel(item: Evidence): string {
  return [
    item.fields.map((field) => field.label).join(", "),
    item.axes.map((axis) => axis.label).join(", "),
    period(item),
    filterLabel(item),
  ]
    .filter(Boolean)
    .join(" · ");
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
  if (op !== "count" && cells.some((entry) => entry.family !== cells[0]!.family))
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
  if (op === "cell") {
    if (values.length === 1) return left!;
    throw new Error("Referência múltipla");
  }
  if (values.length !== two || !right || !left) throw new Error("Operandos inválidos");
  if (op === "diff") return left.minus(right);
  if (right.isZero()) throw new Error("Base nula");
  if (op === "times") return left.div(right);
  return (op === "variation" ? left.minus(right) : left).times(hundred).div(right);
}
const scalable = new Set(["money", "people", "lessons", "count"]);
const minimumThousands = 10;
type Display = { unit: string; style: "mil" | "decimal" | "exact" };
function format(number: Prisma.Decimal, { unit, style }: Display): string {
  const scale =
    style === "mil" && scalable.has(unit) && number.abs().gte(thousand * minimumThousands);
  const value = scale ? number.div(thousand) : number;
  const amount = displayAmount(value, { scale, style });
  return (
    (unit === "money" ? "R$ " : "") +
    localized(amount) +
    (scale ? " mil" : "") +
    (unit === "ratio" ? "%" : "")
  );
}
function displayAmount(
  value: Prisma.Decimal,
  { scale, style }: { scale: boolean; style: Display["style"] },
): Prisma.Decimal {
  if (style === "mil" && !scale) return value;
  const digits = style === "decimal" ? 1 : two;
  const rounded = value.toDecimalPlaces(scale ? 0 : digits, Prisma.Decimal.ROUND_HALF_UP);
  return rounded.isZero() ? value : rounded;
}
function localized(amount: Prisma.Decimal): string {
  const [integer, fraction] = amount.abs().toFixed(amount.decimalPlaces()).split(".");
  return (
    (amount.isNegative() && !amount.isZero() ? "-" : "") +
    BigInt(integer!).toLocaleString("pt-BR") +
    (fraction ? "," + fraction : "")
  );
}
function displayStyle(style: string | undefined): Display["style"] {
  return style === "mil" || style === "decimal" ? style : "exact";
}
export function resolveQuantity(body: string, sources: Sources): Quantity {
  const match = /^(?:([a-z]+)\(([^()|]+)\)|([^()|]+))(?:\|(mil|decimal))?$/u.exec(body);
  if (!match) throw new Error("Número inválido");
  const op = match[1] ?? "cell";
  const description = operations.get(op);
  if (!description) throw new Error("Operação inválida");
  const cells = inputs((match[2] ?? match[3])!, sources);
  const unit = operationUnit(op, cells);
  const value =
    format(calculate(op, cells), { unit, style: displayStyle(match[4]) }) +
    (op === "times" ? " vezes" : "");
  const detail = wildcardRange(match[2], op)
    ? cells[0]!.population
    : cells.map((entry) => entry.detail).join(" / ");
  const label = (op === "cell" ? detail : description + " (" + detail + ")") + ": ";
  if (label.length > maxLabel) throw new Error("Detalhamento extenso");
  return {
    label,
    value,
    cells,
    detail:
      description +
      " · " +
      detail +
      " · " +
      [...new Set(cells.map((entry) => entry.scope))].join(" / "),
  };
}

function numberAt(row: Evidence["rows"][number], name: string): number {
  const value = row[name];
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("Célula indisponível");
  return value;
}

function canSum(item: Evidence, field: Evidence["fields"][number]): boolean {
  return (
    field.unit !== "ratio" &&
    (item.operation ? additive(item, field) : Object.hasOwn(item.totals, field.name))
  );
}

function operationUnit(op: string, cells: Cell[]): string {
  let unit = cells[0]!.unit;
  if (op === "times") return "multiple";
  if (op === "count") unit = "count";
  if (["share", "variation"].includes(op)) unit = "ratio";
  if (
    op === "sum" &&
    cells.some(
      (entry) =>
        !entry.additive ||
        entry.name !== cells[0]!.name ||
        entry.key.split(":")[0] !== cells[0]!.key.split(":")[0] ||
        entry.key.includes(":total:"),
    )
  )
    throw new Error("Soma inválida");
  return unit;
}
function wildcardRange(body: string | undefined, op: string): boolean {
  return !!body?.includes("*") && !["times", "diff", "share", "variation"].includes(op);
}
