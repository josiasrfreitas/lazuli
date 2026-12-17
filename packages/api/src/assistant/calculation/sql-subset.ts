import type { SqlRequest } from "./contract.js";
import type { Row } from "../result.js";
import { OutOfScope, uncertainFilter } from "./coverage.js";
import { Workspace } from "./workspace.js";
import { maskLiterals, selects, surface } from "./sql-text.js";
/** Whether the statement's own limit left rows out. */
export async function limitRemoves(request: SqlRequest, count: number): Promise<boolean> {
  const { sql } = request;
  const limit = surface(sql).search(/\b(?:limit|offset)\b/iu);
  return limit >= 0 && removed(request, { complete: sql.slice(0, limit), count });
}
/** A limit or a ranking inside the statement may have left rows out before they were added up. */
export function limitedInside({ sql }: SqlRequest): boolean {
  const masked = maskLiterals(sql);
  const flat = surface(sql);
  const limits = /\b(?:limit|offset|row_number|rank|dense_rank|ntile)\b/giu;
  return [...masked.matchAll(limits)].some(({ index }) => flat[index] === " ");
}
export async function partialResult(
  request: SqlRequest,
  { rows, limited }: { rows: Row[]; limited: boolean },
): Promise<boolean> {
  const { tables } = request;
  const inherited = tables.some((table) => table.partial);
  if (inherited && narrowsSubset(request) && (await noMatches(request, rows)))
    throw new OutOfScope(
      "O resultado contém apenas um recorte das linhas. Refaça a leitura completa antes de calcular.",
    );
  if (inherited || limited) return true;
  return excludedRows(request, rows.length);
}
async function excludedRows(request: SqlRequest, count: number): Promise<boolean> {
  const { sql, tables } = request;
  for (const statement of selects(sql)) {
    const complete = withoutFilter(statement, statement === sql && uncertainFilter(sql, tables));
    if (!complete) continue;
    if (await removed(request, { complete: sql.replace(statement, () => complete), count }))
      return true;
  }
  return false;
}
// Compare the entire statement so dependent CTEs retain their scope.
function withoutFilter(statement: string, uncertain: boolean): string | undefined {
  const flat = surface(statement);
  const where = flat.search(/\bwhere\b/iu);
  if (where < 0) return;
  const end = flat
    .slice(where)
    .search(/\b(?:group\s+by|order\s+by|having|limit|union|except|intersect)\b/iu);
  const clause = maskLiterals(statement.slice(where, end < 0 ? undefined : where + end));
  if (!uncertain && !/<>|!=|\bnot\s+(?:in|like)\b|\bis\s+not\b(?!\s+null\b)/iu.test(clause)) return;
  return statement.slice(0, where) + (end < 0 ? "" : statement.slice(where + end));
}
async function removed(
  { tables, signal }: SqlRequest,
  { complete, count }: { complete: string; count: number },
): Promise<boolean> {
  const result = await new Workspace(tables, signal).verify(
    "SELECT COUNT(*) AS n FROM (" + complete.trim().replace(/;$/u, "") + ")",
  );
  if (result.status !== "ok" || result.truncated || result.rows.length !== 1) return true;
  const size = result.rows[0]?.n;
  return typeof size !== "number" || size !== count;
}

export function narrowsSubset({ tables, sql }: SqlRequest): boolean {
  return (
    tables.some((table) => table.partial) &&
    /\b(?:where|group\s+by|having|filter)\b/iu.test(maskLiterals(sql))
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
  const check = await new Workspace(tables, signal).verify(
    prefix + "SELECT 1 AS present " + sql.slice(from).trim().replace(/;$/u, ""),
  );
  return check.status !== "ok" || check.truncated || check.rows.length === 0;
}
