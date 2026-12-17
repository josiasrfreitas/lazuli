import type { Row } from "../result.js";
import type { SqlRequest } from "./contract.js";
import { retainJoinMarker, projectOrigins, type Origin } from "./lineage.js";
import { numbered, relations, type Relation } from "./sql-proof.js";
import { surface, maskLiterals } from "./sql-text.js";
import { Workspace } from "./workspace.js";

// A pre-aggregated CTE has no SQLite rowid. Number each relation after it
// has been computed and verify that adding the ids preserves every value.
export async function traceDerivedJoin(
  { sql, tables, signal }: SqlRequest,
  output: Row[],
): Promise<void> {
  const flat = surface(sql);
  if (!/\bjoin\b/iu.test(flat) || /\b(?:union|distinct|group\s+by)\b/iu.test(flat)) return;
  const from = flat.search(/\bfrom\b/iu);
  const start = flat.search(/\bselect\b/iu);
  const relation = sql.slice(from);
  const inputs = relations(relation);
  const ids = inputs.flatMap((input) => [
    input.alias + "." + input.key,
    input.alias + "." + input.key + "_size",
  ]);
  const statement = sql.slice(0, from) + ", " + ids.join(",") + " " + numbered(relation, inputs);
  const result = await new Workspace(tables, signal).verify(statement);
  if (result.status !== "ok" || result.truncated || result.rows.length !== output.length)
    return retainJoinMarker(output);
  const fields = selectors(sql.slice(start, from), inputs);
  if (!matches(result.rows, output)) return retainJoinMarker(output);
  if (scalarLookup(result.rows, { inputs, fields })) {
    for (const row of output) projectOrigins(row, { first: {}, fields: new Map(), joined: false });
    return;
  }
  attach({ rows: result.rows, output }, { fields, inputs });
}
function matches(rows: Row[], output: Row[]): boolean {
  return output.every((row, index) =>
    Object.entries(row).every(([field, value]) => rows[index]?.[field] === value),
  );
}
function selectors(projection: string, inputs: Relation[]): Relation[][] {
  const masked = maskLiterals(projection).toLowerCase();
  const indices = [
    -1,
    ...[...surface(projection).matchAll(/,/gu)].map((item) => item.index),
    projection.length,
  ];
  return indices.slice(1).map((end, index) => {
    const expression = masked.slice(indices[index]! + 1, end);
    // A scalar denominator scales the numerator without contributing an
    // additional measure. A scalar selected on its own still repeats.
    const value = expression.replaceAll(/\/\s*\w+\.\w+\b/gu, "");
    const aliases = new Set([...value.matchAll(/\b(\w+)\./gu)].map((item) => item[1]));
    const selected = inputs.filter((input) => aliases.has(input.alias.toLowerCase()));
    return selected.length === 0 ? inputs : selected;
  });
}
function attach(
  { rows, output }: { rows: Row[]; output: Row[] },
  { fields, inputs }: { fields: Relation[][]; inputs: Relation[] },
): void {
  const ids = new Map<string, symbol>();
  const roots = new Map<symbol, Row>();
  for (const [index, row] of rows.entries()) {
    const id = (input: Relation): symbol => {
      const key = input.key + "_" + String(row[input.key] ?? index);
      if (!ids.has(key)) ids.set(key, Symbol());
      return ids.get(key)!;
    };
    const root = id(inputs[0]!);
    if (!roots.has(root)) roots.set(root, {});
    const out = output[index]!;
    const columns = new Map<string, Origin>();
    for (const [position, name] of Object.keys(out).entries())
      columns.set(
        name,
        (fields[position] ?? inputs).map((input) => id(input)),
      );
    projectOrigins(out, { first: roots.get(root)!, fields: columns, joined: true });
  }
}

// A scalar lookup cannot multiply rows of the other relation. Measure
// cardinality before ON and WHERE, not just the matching key values.
function scalarLookup(
  rows: Row[],
  { inputs, fields }: { inputs: Relation[]; fields: Relation[][] },
): boolean {
  if (rows.length <= 1) return true;
  const many = inputs.filter((input) => rows.some((row) => Number(row[input.key + "_size"]) > 1));
  return (
    many.length === 1 && fields.every((owners) => owners.length === 1 && owners[0] === many[0])
  );
}
