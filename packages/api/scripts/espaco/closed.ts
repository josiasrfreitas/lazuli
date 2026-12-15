import { z } from "zod";
import { Prisma } from "@lazuli/db/prisma";
// Snapshot of #424 at 8c00a2981, with the fixture READ adapter replacing Evidence.
import type { Row, Table as Input } from "./workspace.js";
const two = 2,
  hundred = 100;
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
const maxColumns = 16;
const maxRows = 500;
const maxAxes = 3;
const column = z.string().regex(/^[a-z][a-z0-9_.]{0,63}$/u);
const source = z.string().regex(/^r[1-9]\d?$/u);
const comparison = z.enum(["gt", "gte", "lt", "lte", "eq"]);
const direction = z.enum(["asc", "desc"]);
const alias = z.string().regex(/^[\p{L} ][\p{L} -]{0,35}$/u);
export const composition = z.strictObject({
  source,
  join: source.optional(),
  filter: z.strictObject({ column, test: comparison, value: z.number().finite() }).optional(),
  compute: z
    .discriminatedUnion("op", [
      z.strictObject({ op: z.enum(["diff", "variation"]), column, base: column }),
      z.strictObject({ op: z.literal("share"), column, total: source.optional() }),
      z.strictObject({ op: z.literal("subtotal"), column, by: z.array(column).max(maxAxes) }),
      z.strictObject({ op: z.literal("pivot"), column, axis: column }),
      z.strictObject({ op: z.literal("bucket"), column, threshold: z.number().finite() }),
    ])
    .optional(),
  order: z
    .strictObject({
      column,
      direction,
      rank: z.boolean().optional(),
      limit: z.number().int().positive().max(maxRows).optional(),
    })
    .optional(),
  select: z
    .array(z.strictObject({ column, alias: alias.optional() }))
    .min(1)
    .max(maxColumns)
    .optional(),
});
export type Composition = z.infer<typeof composition>;
const messages = {
  source: "Use o id de um resultado completo disponível. Releia detalhes pessoais em outro turno.",
  grain: "Use eixos iguais e uma linha por grupo. Não cruze chaves ambíguas.",
  column: "Escolha uma medida numérica disponível e mantenha os eixos.",
  population:
    "Use a mesma população e unidade. Não misture caixa e vencimentos nem some pessoas distintas.",
  limit: "Reduza os grupos ou as colunas antes de compor.",
  private: "Em eixos pessoais, mantenha a tabela local sem cruzar ou girar as linhas.",
};
export class Refusal extends Error {
  constructor(readonly code: keyof typeof messages) {
    super(messages[code]);
  }
}
type Axis = { name: string; label: string };
type Field = Axis & { unit: string; scope: string; additive: boolean; population: string };
type Values = Record<string, Row[string]>;
type Entry = { values: Values; refs: Record<string, string[]> };
export type Table = {
  axes: Axis[];
  fields: Field[];
  entries: Entry[];
  hidden: boolean;
  groups?: Record<string, string[]>;
  denominator?: Entry;
};
function pick(values: Row, names: string[]): Values {
  return Object.fromEntries(names.map((name) => [name, values[name] ?? null]));
}
const axisKey = (name: string) => name;
export function table(input: Input): Table {
  const axes = input.columns
    .filter((c) => c.type !== "number")
    .map(({ name }) => ({ name, label: name }));
  const fields = input.columns
    .filter((c) => c.type === "number")
    .map(({ name, unit }) => ({
      name,
      label: name,
      scope: name,
      unit: unit ?? "count",
      additive: ["recebido", "faltas", "vagas", "linhas"].includes(name),
      population: name,
    }));
  const entries = input.rows.map((values, i) => ({
    values: { ...values },
    refs: Object.fromEntries(
      input.columns.map(({ name }) => [name, [input.name + ":" + i + ":" + name]]),
    ),
  }));
  return { axes, fields, entries, hidden: false };
}
function metric(data: Table, name: string): Field {
  const field = data.fields.find((entry) => entry.name === name);
  if (!field) throw new Refusal("column");
  return field;
}
function key(entry: Entry, axes: Axis[]): string {
  return JSON.stringify(axes.map((axis) => entry.values[axis.name]));
}
function unique(data: Table, axes: Axis[]): Map<string, Entry> {
  const map = new Map(data.entries.map((entry) => [key(entry, axes), entry]));
  if (map.size !== data.entries.length) throw new Refusal("grain");
  return map;
}
function join(data: Table, right: Table): void {
  if (data.hidden || right.hidden) throw new Refusal("private");
  if (data.axes.length !== right.axes.length) throw new Refusal("grain");
  const axes = data.axes.map((axis) => {
    const match = right.axes.find(
      (other) => axisKey(other.name) === axisKey(axis.name) && other.label === axis.label,
    );
    if (!match) throw new Refusal("grain");
    return match;
  });
  const lookup = unique(right, axes);
  const pairs = unique(data, data.axes);
  const columns = right.fields.map((field) => {
    const name = data.fields.some((other) => other.name === field.name)
      ? "b." + field.name
      : field.name;
    append(data, { ...field, name });
    return { name, original: field.name };
  });
  data.entries = [];
  for (const [group, left] of pairs) {
    const other = lookup.get(group);
    if (!other) continue;
    for (const { name, original } of columns) {
      left.values[name] = other.values[original] ?? null;
      left.refs[name] = other.refs[original]!;
    }
    data.entries.push(left);
  }
}
function append(data: Table, field: Field): void {
  if ([...data.axes, ...data.fields].some((other) => other.name === field.name))
    throw new Refusal("column");
  data.fields.push(field);
}
function number(entry: Entry, name: string): number {
  const value = entry.values[name];
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Refusal("column");
  return value;
}
function calculate(op: string, values: number[]): number | null {
  if (values.length === 0 || (["variation", "share"].includes(op) && values[1] === 0)) return null;
  const result = arithmetic(
    op,
    values.map((value) => new Prisma.Decimal(value)),
  );
  if (!result.isFinite() || result.abs().gt(Number.MAX_SAFE_INTEGER)) throw new Refusal("limit");
  return result.toNumber();
}
type Compute = NonNullable<Composition["compute"]>;
function grouped(data: Table, axes: Axis[]): Map<string, Entry[]> {
  const result = new Map<string, Entry[]>();
  for (const entry of data.entries) {
    const group = key(entry, axes);
    const rows = result.get(group) ?? [];
    rows.push(entry);
    result.set(group, rows);
  }
  return result;
}
function baseRow(entry: Entry, axes: Axis[]): Entry {
  const names = axes.map((axis) => axis.name);
  return {
    values: pick(entry.values, names),
    refs: Object.fromEntries(names.map((name) => [name, entry.refs[name]!])),
  };
}
function subtotal(data: Table, { field, by }: { field: Field; by: string[] }): void {
  const axes = data.axes.filter((axis) => by.includes(axis.name));
  if (axes.length !== by.length) throw new Refusal("grain");
  if (!field.additive) throw new Refusal("population");
  const { name } = field;
  data.entries = Array.from(grouped(data, axes).values(), (group) => {
    const row = baseRow(group[0]!, axes);
    row.values[name] = calculate(
      "sum",
      group.map((entry) => number(entry, name)),
    );
    row.refs[name] = group.flatMap((entry) => entry.refs[name]!);
    return row;
  });
  data.axes = axes;
  data.fields = [field];
}
function pivot(data: Table, { field, axis }: { field: Field; axis: string }): void {
  const axes = data.axes.filter((entry) => entry.name !== axis);
  if (axes.length === data.axes.length) throw new Refusal("grain");
  unique(data, data.axes);
  const labels = [...new Set(data.entries.map((entry) => entry.values[axis]))];
  if (labels.length === 0 || labels.length > maxColumns) throw new Refusal("limit");
  data.fields = labels.map((label, index) => ({
    ...field,
    name: "p" + index,
    label: field.label + " · " + String(label),
  }));
  data.entries = Array.from(grouped(data, axes).values(), (group) => {
    const row = baseRow(group[0]!, axes);
    for (const entry of group) {
      const name = "p" + labels.indexOf(entry.values[axis]);
      row.values[name] = entry.values[field.name] ?? null;
      row.refs[name] = entry.refs[field.name]!;
    }
    return row;
  });
  data.axes = axes;
}
function derived(name: string, { label, unit }: { label: string; unit: string }): Field {
  return { name, label, unit, scope: label, additive: false, population: name };
}
function compute(data: Table, step: Compute): void {
  const { op, column: name } = step;
  const field = metric(data, name);
  if (data.hidden && op === "pivot") throw new Refusal("private");
  if (op === "subtotal") return subtotal(data, { field, by: step.by });
  if (op === "pivot") return pivot(data, { field, axis: step.axis });
  if (op === "bucket") {
    data.axes.push({ name: op, label: "Faixa de " + field.label });
    for (const entry of data.entries) {
      entry.values[op] = (number(entry, name) < step.threshold ? "< " : "≥ ") + step.threshold;
      entry.refs[op] = entry.refs[name]!;
    }
    return;
  }
  if (op === "share") return share(data, field);
  difference(data, { field, op, base: metric(data, step.base) });
}
function difference(
  data: Table,
  { field, op, base }: { field: Field; op: "diff" | "variation"; base: Field },
): void {
  const name = field.name;
  if (field.population !== base.population || field.unit !== base.unit)
    throw new Refusal("population");
  const label =
    (op === "diff" ? "Diferença" : "Variação") +
    " de " +
    field.label +
    " em relação a " +
    base.label;
  append(data, derived(op, { label, unit: op === "diff" ? field.unit : "ratio" }));
  for (const entry of data.entries) {
    entry.values[op] = calculate(op, [number(entry, name), number(entry, base.name)]);
    entry.refs[op] = [...entry.refs[name]!, ...entry.refs[base.name]!];
  }
}
function share(data: Table, field: Field): void {
  // A distinct headcount needs a separate whole-population denominator.
  if (!field.additive && !data.denominator) throw new Refusal("population");
  const { name } = field;
  const sum = data.denominator
    ? number(data.denominator, name)
    : calculate(
        "sum",
        data.entries.map((entry) => number(entry, name)),
      );
  append(
    data,
    derived("share", { label: "Participação de " + field.label + " no recorte", unit: "ratio" }),
  );
  const refs = data.denominator?.refs[name] ?? data.entries.flatMap((entry) => entry.refs[name]!);
  data.groups = { ...data.groups, total: refs };
  for (const entry of data.entries) {
    entry.values.share = sum === null ? null : calculate("share", [number(entry, name), sum]);
    entry.refs.share = [...entry.refs[name]!, "@total"];
  }
}
function sort(data: Table, order: NonNullable<Composition["order"]>): void {
  const field = metric(data, order.column);
  const sign = order.direction === "asc" ? 1 : -1;
  const value = (entry: Entry): number => number(entry, field.name);
  data.entries.sort(
    (left, right) =>
      sign * (value(left) - value(right)) ||
      key(left, data.axes).localeCompare(key(right, data.axes)),
  );
  if (order.rank) {
    append(data, derived("rank", { label: "Posição por " + field.label, unit: "count" }));
    const refs = data.entries.flatMap((entry) => entry.refs[field.name]!);
    data.groups = { ...data.groups, ranking: refs };
    let rank = 1;
    for (const [index, entry] of data.entries.entries()) {
      if (index && value(entry) !== value(data.entries[index - 1]!)) rank = index + 1;
      entry.values.rank = rank;
      entry.refs.rank = [...entry.refs[field.name]!, "@ranking"];
    }
  }
  if (order.limit) data.entries = data.entries.slice(0, order.limit);
}
function filterRows(data: Table, filter: NonNullable<Composition["filter"]>): void {
  const field = metric(data, filter.column);
  data.entries = data.entries.filter((entry) => {
    const value = number(entry, field.name);
    const target = filter.value;
    return {
      gt: value > target,
      gte: value >= target,
      lt: value < target,
      lte: value <= target,
      eq: value === target,
    }[filter.test];
  });
}
export function transform(data: Table, request: Composition & { right?: Table }): Table {
  if (request.right) join(data, request.right);
  if (request.filter) filterRows(data, request.filter);
  if (request.compute) compute(data, request.compute);
  if (request.order) sort(data, request.order);
  if (request.select) {
    data.fields = request.select.map(({ column: name, alias: label }) => {
      const field = metric(data, name);
      return label ? { ...field, label: label + " (" + field.label + ")" } : field;
    });
  }
  const names = [
    ...data.axes.filter((axis) => axis.name !== "bucket"),
    ...data.fields,
    ...data.axes.filter((axis) => axis.name === "bucket"),
  ].map((field) => field.name);
  if (names.length > maxColumns || new Set(names).size !== names.length) throw new Refusal("limit");
  for (const entry of data.entries) entry.values = pick(entry.values, names);
  return data;
}
