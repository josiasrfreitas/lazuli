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
  if (inherited && where >= 0 && empty(rows))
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
function empty(rows: Row[]): boolean {
  return rows.every((row) =>
    Object.values(row).every((value) => value === 0 || value === null || value === false),
  );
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
