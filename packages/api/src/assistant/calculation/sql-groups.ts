import type { SqlRequest } from "./contract.js";
import { Workspace } from "./workspace.js";
import { maskLiterals } from "./sql-text.js";
import type { Row } from "../result.js";
function* clausesIn(masked: string): Generator<RegExpExecArray> {
  const clauses = [
    ...masked.matchAll(
      /\b(?:select|from|group\s+by|having|union|except|intersect|order\s+by|limit)\b|[(),]/gi,
    ),
  ];
  let depth = 0;
  for (const token of clauses) {
    const name = token[0].toLowerCase();
    if (name === "(") {
      depth++;
      continue;
    }
    if (name === ")") {
      depth--;
      continue;
    }
    if (!depth) yield token;
  }
}
type Grouping = { start: number; from: number; group: number; separators: number[] };
function grouping(masked: string): Grouping | boolean {
  let start = -1,
    from = -1,
    group = -1;
  const separators: number[] = [];
  for (const token of clausesIn(masked)) {
    const name = token[0].toLowerCase();
    if (["union", "except", "intersect"].includes(name)) return false;
    if (name === "select") start = token.index;
    if (name === "," && start >= 0) separators.push(token.index);
    if (name === "from" && from < 0) from = token.index;
    if (name.startsWith("group")) group = token.index;
    if (name === "having") return true;
  }

  return { start, from, group, separators: separators.filter((position) => position < from) };
}
// Use the same aggregates over the same inputs before grouping, never sums of
// per-group averages or distinct counts. Do not change the table consumed by later calculations.
export async function sqlTotals({
  sql: input,
  tables,
  signal,
}: SqlRequest): Promise<{ grouped?: boolean; grand?: Row | undefined; additive?: string[] }> {
  const sql = input.trim().replace(/;$/, "");
  const masked = maskLiterals(sql);

  const parsed = grouping(masked);
  if (typeof parsed === "boolean") return { grouped: parsed };
  const { start, from, group, separators } = parsed;
  if (start < 0 || from < start || group < from) return {};
  const bounds = [start + "select".length - 1, ...separators, from];
  const metrics = bounds.slice(1).flatMap((end, index) => {
    const beg = bounds[index]! + 1;
    const part = masked.slice(beg, end);
    if (!/\b(?:count|sum|avg|min|max)\s*\(/i.test(part) || /\b(?:over|select)\b/i.test(part))
      return [];
    return [sql.slice(beg, end)];
  });
  if (metrics.length === 0) return { grouped: true };
  const statement =
    sql.slice(0, start) + "SELECT " + metrics.join(",") + " " + sql.slice(from, group);
  const result = await new Workspace(tables, signal).verify(statement);
  if (result.status !== "ok" || result.truncated || result.rows.length !== 1)
    throw new Error("Não foi possível conferir o total geral. Reveja o agrupamento.");
  const additive = metrics.flatMap((expression) => {
    const match = /^\s*(?:count|sum)\(\s*(?:\*|(?:\w+\.)?\w+)\s*\)\s+as\s+(\w+)\s*$/iu.exec(
      expression,
    );
    return match ? [match[1]!] : [];
  });
  return { grouped: true, grand: result.rows[0], additive };
}
