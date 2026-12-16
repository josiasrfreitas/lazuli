import type { Result, Row } from "../result.js";
import { Workspace } from "./workspace.js";

export const level = (key: string) => /(?:^|_)(?:estagio|nivel)(?:_|$)/i.test(key);
export function displayGroups(rows: Row[], names: string[]) {
  const levels = names.filter(level);
  if (!levels.length) return rows;
  return rows.map((row) => ({
    ...row,
    ...Object.fromEntries(
      levels.filter((k) => row[k] == null).map((k) => [k, "sem nível informado"]),
    ),
  }));
}

// Use the same aggregates over the same inputs before grouping, never sums of
// per-group averages or distinct counts. Do not change the table consumed by later calculations.
export async function sqlTotals(input: string, tables: Result[], signal?: AbortSignal) {
  const sql = input.trim().replace(/;$/, "");
  const masked = sql.replace(/'(?:''|[^'])*'/g, (s) => " ".repeat(s.length));
  const clauses = [
    ...masked.matchAll(
      /\b(?:select|from|group\s+by|having|union|except|intersect|order\s+by|limit)\b|[(),]/gi,
    ),
  ];
  let depth = 0,
    start = -1,
    from = -1,
    group = -1;
  const separators: number[] = [];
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
    if (depth) continue;
    if (["union", "except", "intersect"].includes(name)) return {};
    if (name === "select") start = token.index;
    if (name === "," && start >= 0 && from < 0) separators.push(token.index);
    if (name === "from" && from < 0) from = token.index;
    if (name.startsWith("group")) group = token.index;
    if (name === "having") return { grouped: true };
  }
  if (start < 0 || from < start || group < from) return {};
  const bounds = [start + 5, ...separators, from];
  const metrics = bounds.slice(1).flatMap((end, i) => {
    const beg = bounds[i]! + 1;
    const part = masked.slice(beg, end);
    if (!/\b(?:count|sum|avg|min|max)\s*\(/i.test(part) || /\b(?:over|select)\b/i.test(part))
      return [];
    return [sql.slice(beg, end)];
  });
  if (!metrics.length) return { grouped: true };
  const statement =
    sql.slice(0, start) + "SELECT " + metrics.join(",") + " " + sql.slice(from, group);
  const result = await new Workspace(tables, signal).query(statement);
  if (result.status !== "ok" || result.rows.length !== 1) return { grouped: true };
  return { grouped: true, grand: result.rows[0] };
}
