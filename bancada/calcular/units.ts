import type { Column, Row, Result } from "../chat/contract.js";
export type Units = Map<string, string | undefined>;
export function units(columns: Column[]): Units {
  return new Map(
    columns.map((c) => [
      c.name,
      c.unit ??
        (/_reais$/i.test(c.name)
          ? "reais"
          : /(?:Cents|_centavos)$/i.test(c.name)
            ? "centavos"
            : undefined),
    ]),
  );
}
export function metricUnit(spec: string, available: Units) {
  const [fn, name] = spec.split(":");
  return name && ["sum", "avg", "min", "max"].includes(fn!) ? available.get(name) : undefined;
}
// Only direct projections and simple aggregates retain a known currency unit.
// Never infer the unit of arbitrary arithmetic from the name of an input.
export function sqlUnits(sql: string, tables: Result[]): Units {
  const result: Units = new Map();
  const clean = sql.replace(/'(?:''|[^'])*'/g, "?").replaceAll('"', "");
  const expr =
    /(?:\bselect\s+(?:distinct\s+)?|,\s*)(?:(?:sum|avg|min|max)\s*\(\s*(?:distinct\s+)?(?:(\w+)\.)?(\w+)\s*\)|(?:(\w+)\.)?(\w+))(?:\s+as\s+(\w+))?\s*(?=,|\bfrom\b)/gi;
  for (const m of clean.matchAll(expr)) {
    const key = (m[2] ?? m[4])!,
      table = m[1] ?? m[3];
    const candidates = tables
      .filter((t) => !table || !tables.some((v) => v.name === table) || t.name === table)
      .flatMap((t) => t.columns)
      .filter((c) => c.name.toLowerCase() === key.toLowerCase());
    const labels = new Set<string | undefined>();
    for (const c of candidates) labels.add(units([c]).get(c.name));
    if (labels.size === 1) result.set(m[5] ?? key, [...labels][0]);
  }
  if (/\bselect\s+\*\s+from\b/i.test(clean) && tables.length === 1)
    return units(tables[0]!.columns);
  return result;
}
export function label(columns: Column[], rows: Row[], known: Units) {
  const labeled = columns.map((c) => {
    const unit = known.get(c.name);
    if (!unit) {
      const { unit: _, ...rest } = c;
      return rest;
    }
    const suffix = unit === "reais" ? "_reais" : unit === "centavos" ? "_centavos" : "";
    const name =
      c.name.endsWith(suffix) || (unit === "centavos" && /Cents$/.test(c.name))
        ? c.name
        : c.name + suffix;
    return { ...c, name, unit };
  });
  if (new Set(labeled.map((c) => c.name)).size !== columns.length)
    throw Error("Use nomes diferentes para as colunas monetárias.");
  if (labeled.every((c, i) => c.name === columns[i]!.name)) return { columns: labeled, rows };
  return {
    columns: labeled,
    rows: rows.map((r) =>
      Object.fromEntries(labeled.map((c, i) => [c.name, r[columns[i]!.name] ?? null])),
    ),
  };
}
