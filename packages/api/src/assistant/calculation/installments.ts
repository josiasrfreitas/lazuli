import type { Result, Row } from "../result.js";
import { Workspace } from "./workspace.js";

export function installments(rows: Row[]) {
  return [...new Set(rows.flatMap((r) => (typeof r.parcela === "string" ? [r.parcela] : [])))];
}

// Trace the contributing installments only when the original row set can be identified.
// Reuse exactly the same isolated SQL workspace, with no extra database access.
export async function sqlInstallments(
  sql: string,
  tables: Result[],
  rows: Row[],
  names: string[],
  signal?: AbortSignal,
) {
  if (names.includes("parcela")) return installments(rows);
  if (tables.length !== 1 || !tables[0]!.columns.some((c) => c.name === "parcela"))
    return undefined;
  const skeleton = sql.replace(/'(?:''|[^'])*'/g, (s) => " ".repeat(s.length));
  if (
    !/^\s*select\b/i.test(skeleton) ||
    /\b(join|having|union|except|intersect|limit|offset|case|over)\b/i.test(skeleton) ||
    (skeleton.match(/\bselect\b/gi) ?? []).length !== 1
  )
    return undefined;
  const from = skeleton.search(/\bfrom\b/i);
  if (from < 0) return undefined;
  const end = skeleton.search(/\b(?:group|order)\s+by\b/i);
  const relation = sql
    .slice(from, end < 0 ? undefined : end)
    .trim()
    .replace(/;$/, "");
  const result = await new Workspace(tables, signal).query("SELECT DISTINCT parcela " + relation);
  if (result.status !== "ok" || result.truncated) return undefined;
  return installments(result.rows);
}
