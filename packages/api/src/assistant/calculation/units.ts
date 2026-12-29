import { CalculationError } from "../codes.js";
import type { Column, Row, Result } from "../result.js";
import type { SqlRequest } from "./contract.js";
import { queries, type Shape, type Statement } from "./sql-terms.js";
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
type Source = { tables: Result[]; derived: Units };
/**
 * The units of a SELECT's columns. Only a whole column or a whole aggregate keeps one, through
 * every query it passes; any arithmetic leaves the unit unknown, whatever its name says.
 */
export function sqlUnits({ sql, tables }: SqlRequest, names: string[]): Units {
  let units: Units = new Map();
  const derived: Units = new Map();
  for (const query of queries(sql)) {
    units = queryUnits(query, { tables, derived });
    for (const [name, unit] of units)
      derived.set(name, !derived.has(name) || derived.get(name) === unit ? unit : undefined);
  }
  return new Map(names.map((name) => [name, units.get(name.toLowerCase())]));
}
/** A column takes the name that the first SELECT gives it and the unit that all of them agree on. */
function queryUnits(arms: Statement[], source: Source): Units {
  const [first] = arms;
  if (!first) return new Map();
  if (arms.some(({ star }) => star))
    return arms.length === 1 ? everyUnit(first, source) : new Map();
  return new Map(
    first.terms.flatMap(({ name }, index) => {
      if (name === undefined) return [];
      const found = new Set(arms.map(({ terms }) => shapeUnit(terms[index]?.shape, source)));
      return [[name, found.size === 1 ? [...found][0] : undefined] as const];
    }),
  );
}
function everyUnit({ terms }: Statement, source: Source): Units {
  const { tables, derived } = source;
  const result: Units = new Map(derived);
  if (tables.length === 1)
    for (const [name, unit] of measures(tables[0]!)) {
      const key = name.toLowerCase();
      result.set(key, !result.has(key) || result.get(key) === unit ? unit : undefined);
    }
  for (const { name, shape } of terms)
    if (name !== undefined) result.set(name, shapeUnit(shape, source));
  return result;
}
function shapeUnit(shape: Shape | undefined, source: Source): string | undefined {
  if (!shape || shape.kind === "unknown") return;
  if (shape.kind === "aggregate" && shape.call === "count") return "count";
  const labels = unitsNamed(shape, source);
  return labels.size === 1 ? [...labels][0] : undefined;
}
/** The units of every input column of this name, within the qualified table when there is one. */
function unitsNamed(
  { name, qualifier }: { name: string; qualifier: string | undefined },
  { tables, derived }: Source,
): Set<string | undefined> {
  const qualified = tables.filter((table) => table.name === qualifier);
  const labels = new Set<string | undefined>();
  if (qualified.length === 0 && derived.has(name)) labels.add(derived.get(name));
  for (const table of qualified.length > 0 ? qualified : tables) {
    const known = measures(table);
    for (const column of table.columns)
      if (column.name.toLowerCase() === name) labels.add(known.get(column.name));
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
