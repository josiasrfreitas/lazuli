import { CalculationError } from "../codes.js";
import type { Result } from "../result.js";
import type { SqlRequest } from "./contract.js";
import { Workspace } from "./workspace.js";
import { maskLiterals, withFilter } from "./sql-text.js";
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
  const result = await new Workspace(tables, signal).verify("SELECT DISTINCT parcela " + relation);
  if (result.status !== "ok" || result.truncated)
    throw new CalculationError(
      "calc_unavailable",
      "Não foi possível conferir as parcelas. Reveja o recorte.",
    );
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
  return relation ? withFilter(sql, relation) : undefined;
}
