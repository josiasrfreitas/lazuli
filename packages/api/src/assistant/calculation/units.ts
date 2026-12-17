import type { Column, Row, Result } from "../result.js";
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
export function additiveColumns(table: Result): string[] {
  if (table.name === "calcular") return table.additive ?? [];
  const allowed = new Set(["reais", "centavos", "seats", "people", "count", "minutes", "hours"]);
  return [...units(table.columns)].flatMap(([name, unit]) =>
    unit && allowed.has(unit) ? [name] : [],
  );
}
export function metricUnit(spec: string, available: Units): string | undefined {
  const [fn, name] = spec.split(":");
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
    const key = (match[2] ?? match[4])!,
      qualifier = match[1] ?? match[3];
    const candidates = tables
      .filter(
        (table) =>
          !qualifier ||
          !tables.some((candidate) => candidate.name === qualifier) ||
          table.name === qualifier,
      )
      .flatMap((table) => table.columns)
      .filter((column) => column.name.toLowerCase() === key.toLowerCase());
    const labels = new Set<string | undefined>();
    for (const column of candidates) labels.add(units([column]).get(column.name));
    if (labels.size === 1) result.set(match[5] ?? key, [...labels][0]);
  }
  if (/\bselect\s+\*\s+from\b/i.test(clean) && tables.length === 1)
    return units(tables[0]!.columns);
  return result;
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
    throw new Error("Use nomes diferentes para as colunas monetárias.");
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
