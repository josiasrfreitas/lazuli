import type { Result } from "../result.js";
import type { SqlRequest } from "./contract.js";
import { Workspace } from "./workspace.js";
import { maskLiterals } from "./sql-text.js";
import type { Row } from "../result.js";
import { installments, tracksInstallments } from "./installments.js";
function simpleRelation(sql: string): string | undefined {
  const skeleton = maskLiterals(sql);
  if (
    !/^\s*select\b/i.test(skeleton) ||
    /\b(join|having|union|except|intersect|limit|offset|case|over)\b/i.test(skeleton) ||
    (skeleton.match(/\bselect\b/gi) ?? []).length !== 1
  )
    return;
  const from = skeleton.search(/\bfrom\b/i);
  if (from < 0) return;
  const end = skeleton.search(/\b(?:group|order)\s+by\b/i);
  return sql
    .slice(from, end < 0 ? undefined : end)
    .trim()
    .replace(/;$/, "");
}
// Trace the contributing installments only when the original row set can be identified.
// Reuse exactly the same isolated SQL workspace, with no extra database access.
export async function sqlInstallments(
  { sql, tables, signal }: SqlRequest,
  { rows, names }: { rows: Row[]; names: string[] },
): Promise<string[] | undefined> {
  if (names.includes("parcela")) return installments(rows);
  if (tracksInstallments(rows)) return orderedReferences(rows, tables);
  if (emptyProjection(rows, tables)) return [];
  if (tables.length !== 1 || !tables[0]!.columns.some((column) => column.name === "parcela"))
    return undefined;
  const relation = installmentRelation(sql);
  if (!relation) return;
  const result = await new Workspace(tables, signal).query("SELECT DISTINCT parcela " + relation);
  if (result.status !== "ok" || result.truncated) return undefined;
  return installments(result.rows);
}

function emptyProjection(rows: Row[], tables: Result[]): boolean {
  return rows.length === 0 && tables.length === 1 && tables[0]!.installments !== undefined;
}
// Keep source order stable when SQL changes the presentation order.
function orderedReferences(rows: Row[], tables: Result[]): string[] {
  const selected = installments(rows);
  if (tables.length !== 1) return selected;
  const keep = new Set(selected);
  return installments(tables[0]!.rows).filter((item) => keep.has(item));
}

function installmentRelation(sql: string): string | undefined {
  const relation = simpleRelation(sql);
  const masked = maskLiterals(sql);
  if (!relation || !/\bfilter\s*\(/iu.test(masked)) return relation;
  const aggregates = masked.match(/\b(?:sum|avg|count|min|max|total)\s*\(/giu);
  const filter = /\bfilter\s*\(\s*where\b([^()]*)\)/iu.exec(masked);
  if (!filter || aggregates?.length !== 1) return;
  const start = filter.index + filter[0].indexOf(filter[1]!);
  const condition = sql.slice(start, start + filter[1]!.length);
  const where = maskLiterals(relation).search(/\bwhere\b/iu);
  if (where < 0) return relation + " WHERE (" + condition + ")";
  return (
    relation.slice(0, where) +
    " WHERE (" +
    relation.slice(where + "where".length) +
    ") AND (" +
    condition +
    ")"
  );
}
