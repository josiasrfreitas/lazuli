import { CalculationError } from "../codes.js";
import type { Column, Row, Result } from "../result.js";
import { surface } from "./sql-text.js";
export type Units = Map<string, string | undefined>;
function unitOf(column: Column): string | undefined {
  if (column.unit !== undefined) return column.unit;
  if (/_reais$/i.test(column.name)) return "reais";
  if (/(?:Cents|_centavos)$/i.test(column.name)) return "centavos";
  return;
}
export function units(columns: Column[]): Units {
  return new Map(columns.map((column) => [column.name, unitOf(column)]));
}
/** The units of the numbers, with those the model is not told. */
export function measures(table: Result): Units {
  const known = units(table.columns);
  for (const [name, unit] of Object.entries(table.measures ?? {}))
    if (known.get(name) === undefined) known.set(name, unit);
  return known;
}
const counted = new Set(["seats", "people", "count"]);
/** Whether both numbers are known to measure the same thing. Two unknowns prove nothing. */
export function sameUnit(left: string | undefined, right: string | undefined): boolean {
  if (left === undefined || right === undefined) return false;
  return left === right || (counted.has(left) && counted.has(right));
}
/** The units a calculation may name by itself. */
export const told: ReadonlySet<string> = new Set(["reais", "centavos", "%"]);
export function additiveColumns(table: Result): string[] {
  if (table.name === "calcular") return table.additive ?? [];
  const allowed = new Set([...counted, "reais", "centavos", "minutes", "hours"]);
  return [...measures(table)].flatMap(([name, unit]) => (unit && allowed.has(unit) ? [name] : []));
}
export function metricUnit(spec: string, available: Units): string | undefined {
  const [fn, name] = spec.split(":");
  if (fn === "count" || fn === "distinct") return "count";
  return name && ["sum", "avg", "min", "max"].includes(fn!) ? available.get(name) : undefined;
}
// Only direct projections and simple aggregates retain a known currency unit.
// Never infer the unit of arbitrary arithmetic from the name of an input.
export function sqlUnits(sql: string, tables: Result[]): Units {
  const result: Units = new Map();
  const clean = sql.replaceAll(/'(?:''|[^'])*'/g, "?").replaceAll('"', "");
  const expr =
    /(?:\bselect\s+(?:distinct\s+)?|,\s*)(?:(?:sum|avg|min|max)\s*\(\s*(?:distinct\s+)?(?:(\w+)\.)?(\w+)\s*\)|(?:(\w+)\.)?(\w+))(?:\s+as\s+(\w+))?\s*(?=,|\bfrom\b)/gi;
  for (const match of clean.matchAll(expr)) {
    const key = (match[2] ?? match[4])!;
    const labels = unitsNamed(key, { tables, qualifier: match[1] ?? match[3] });
    if (labels.size === 1) result.set(match[5] ?? key, [...labels][0]);
  }
  if (/\bselect\s+\*\s+from\b/i.test(clean) && tables.length === 1) return measures(tables[0]!);
  const outer = surface(clean);
  for (const match of clean.matchAll(/\bcount\s*\([^()]*\)\s+(?:as\s+)?(\w+)/giu))
    if (outer[match.index] !== " ") result.set(match[1]!, "count");
  return result;
}
/** The units of every input column of this name, within the qualified table when there is one. */
function unitsNamed(
  key: string,
  { tables, qualifier }: { tables: Result[]; qualifier: string | undefined },
): Set<string | undefined> {
  const qualified = qualifier !== undefined && tables.some(({ name }) => name === qualifier);
  const labels = new Set<string | undefined>();
  for (const table of tables.filter(({ name }) => !qualified || name === qualifier)) {
    const known = measures(table);
    for (const { name } of table.columns)
      if (name.toLowerCase() === key.toLowerCase()) labels.add(known.get(name));
  }
  return labels;
}
export function label(
  { columns, rows }: { columns: Column[]; rows: Row[] },
  known: Units,
): { columns: Column[]; rows: Row[] } {
  const labeled = columns.map((column) => {
    const unit = known.get(column.name);
    if (!unit) {
      const copy = { ...column };
      delete copy.unit;
      return copy;
    }
    const suffix = ["reais", "centavos"].includes(unit) ? "_" + unit : "";
    const name =
      column.name.endsWith(suffix) || (unit === "centavos" && column.name.endsWith("Cents"))
        ? column.name
        : column.name + suffix;
    return { ...column, name, unit };
  });
  if (new Set(labeled.map((column) => column.name)).size !== columns.length)
    throw new CalculationError(
      "calc_repeated_name",
      "Use nomes diferentes para as colunas monetárias.",
    );
  if (labeled.every((column, index) => column.name === columns[index]!.name))
    return { columns: labeled, rows };
  return {
    columns: labeled,
    rows: rows.map((record) =>
      Object.fromEntries(
        labeled.map((column, index) => [column.name, record[columns[index]!.name] ?? null]),
      ),
    ),
  };
}
