import type { SqlRequest } from "./contract.js";
import { Workspace } from "./workspace.js";
import { maskLiterals } from "./sql-text.js";
import type { Row } from "../result.js";
import { installments } from "./installments.js";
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
  if (tables.length !== 1 || !tables[0]!.columns.some((column) => column.name === "parcela"))
    return undefined;
  const relation = simpleRelation(sql);
  if (!relation) return;
  const result = await new Workspace(tables, signal).query("SELECT DISTINCT parcela " + relation);
  if (result.status !== "ok" || result.truncated) return undefined;
  return installments(result.rows);
}
