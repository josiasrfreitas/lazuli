import type { SqlRequest } from "./contract.js";
import type { Row } from "../result.js";
import { OutOfScope, uncertainFilter } from "./coverage.js";
import { Workspace } from "./workspace.js";
import { surface } from "./sql-text.js";
export async function partialResult(request: SqlRequest, rows: Row[]): Promise<boolean> {
  const { tables, sql } = request;
  const flat = surface(sql);
  const inherited = tables.some((table) => table.partial);
  const where = flat.search(/\bwhere\b/iu);
  if (inherited && narrowsSubset(request) && (await noMatches(request, rows)))
    throw new OutOfScope(
      "O resultado contém apenas um recorte das linhas. Refaça a leitura completa antes de calcular.",
    );
  if (inherited) return true;
  const limit = flat.search(/\b(?:limit|offset)\b/iu);
  if (limit >= 0 && (await removed(request, { complete: sql.slice(0, limit), count: rows.length })))
    return true;
  if (where < 0 || !uncertainFilter(sql, tables)) return false;
  const end = flat
    .slice(where)
    .search(/\b(?:group\s+by|order\s+by|having|limit|union|except|intersect)\b/iu);
  const complete = sql.slice(0, where) + (end < 0 ? "" : sql.slice(where + end));
  return removed(request, { complete, count: rows.length });
}
async function removed(
  { tables, signal }: SqlRequest,
  { complete, count }: { complete: string; count: number },
): Promise<boolean> {
  const result = await new Workspace(tables, signal).query(
    "SELECT COUNT(*) AS n FROM (" + complete.trim().replace(/;$/u, "") + ")",
  );
  return result.status === "ok" && Number(result.rows[0]?.n) > count;
}

export function narrowsSubset({ tables, sql }: SqlRequest): boolean {
  return (
    tables.some((table) => table.partial) &&
    /\b(?:where|group\s+by|having|filter)\b/iu.test(surface(sql))
  );
}
// A scalar aggregate can return a zero row even when its input was empty.
// Check the filtered relation before treating that row as a valid answer.
async function noMatches({ sql, signal, tables }: SqlRequest, rows: Row[]): Promise<boolean> {
  if (rows.length === 0) return true;
  if (rows.length !== 1 || Object.values(rows[0]!).some((value) => value !== 0 && value !== null))
    return false;
  const flat = surface(sql);
  const from = flat.search(/\bfrom\b/iu);
  if (from < 0) return true;
  const prefix = sql.slice(0, flat.search(/\bselect\b/iu));
  const check = await new Workspace(tables, signal).query(
    prefix + "SELECT 1 AS present " + sql.slice(from).trim().replace(/;$/u, ""),
  );
  return check.status !== "ok" || check.rows.length === 0;
}
