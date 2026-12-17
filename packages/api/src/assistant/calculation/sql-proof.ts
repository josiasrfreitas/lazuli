import type { SqlRequest } from "./contract.js";
import { maskLiterals } from "./sql-text.js";

// COUNT(DISTINCT ...) is invariant to repeated inputs. For every other
// measure after a join, require a proof based on the original row ids.
const aggregate = /\b(?:(?:avg|sum|total)\s*\(|count\s*\((?!\s*distinct\b))/giu;
const unverified =
  "Não foi possível conferir as linhas da junção. Agregue cada fonte pela chave antes de juntar.";
export function requireProof({ sql, tables }: SqlRequest, proved: number): void {
  const masked = maskLiterals(sql).toLowerCase().replaceAll('"', "");
  const expected = [...masked.matchAll(aggregate)].length;
  if (expected === 0 || expected === proved) return;
  if (tables.some((table) => table.joined) || aggregatesJoinedRows(masked))
    throw new Error(unverified);
}

// A SELECT inside parentheses may finish aggregating before the outer
// relation joins it. Only those completed aggregates can be set aside.
type Scope = { select: boolean; joined: boolean; measure: boolean; relation: boolean };
function scope(): Scope {
  return { select: false, joined: false, measure: false, relation: false };
}
function aggregatesJoinedRows(sql: string): boolean {
  const stack: Scope[] = [];
  let current = scope();
  const marked = sql.replaceAll(aggregate, " measure_call (");
  for (const token of marked.match(
    /\b(?:select|from|where|group|order|join|measure_call)\b|[(),]/gu,
  ) ?? []) {
    if (token === "(") {
      stack.push(current);
      current = scope();
    } else if (token === ")") {
      const parent = stack.pop();
      if (!parent) return true;
      parent.joined ||= current.joined;
      if (!current.select) parent.measure ||= current.measure;
      current = parent;
    } else update(current, token);
    if (current.joined && current.measure) return true;
  }
  return false;
}
function update(current: Scope, token: string): void {
  if (token === "select") current.select = true;
  if (token === "from") current.relation = true;
  if (["where", "group", "order"].includes(token)) current.relation = false;
  if (token === "join" || (token === "," && current.relation)) current.joined = true;
  if (token === "measure_call") current.measure = true;
}
