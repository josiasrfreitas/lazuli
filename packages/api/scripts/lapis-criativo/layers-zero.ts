import type { JsonValue } from "../../src/catalog/definition.js";
import type { Input } from "../../src/assistant/calculation/contract.js";
import type { Result } from "../../src/assistant/result.js";

/*
 * A month without enrollments is a zero, and grouping rows by month leaves it out. It is written as
 * zero only when the calculation proves it: one complete read, its rows counted or added up by
 * month, and nothing that could have dropped the month for another reason. Any doubt stays "no
 * record": an empty place is true, a made up zero is not.
 */
const dated = /^(?:data|mes|dia_semana)$/u;
const monthEnd = 31;

function stepsOf(raw: JsonValue | undefined): Input[] | null {
  try {
    const list = typeof raw === "string" ? (JSON.parse(raw) as JsonValue) : raw;
    return Array.isArray(list) ? (list as Input[]) : null;
  } catch {
    return null;
  }
}
/** Filters of the rows, then one grouping, then at most an order without a cut. */
function plainSteps(steps: readonly Input[], x: string): boolean {
  const grouping = steps.findIndex((step) => step.op === "group");
  const group = steps[grouping];
  if (!group || !Array.isArray(group.by) || group.by.length !== 1 || group.by[0] !== x)
    return false;
  return steps.every((step, index) => {
    if (index === grouping) return true;
    if (index > grouping) return step.op === "sort" && step.limit === undefined;
    return step.op === "filter" && typeof step.column === "string" && !dated.test(step.column);
  });
}
function plainSql(sql: string, x: string): boolean {
  const text = sql.replaceAll(/'(?:''|[^'])*'/gu, "?").toLowerCase();
  const where = /\bwhere\b(.*?)\bgroup\s+by\b/su.exec(text)?.[1] ?? "";
  return (
    (text.match(/\bselect\b/gu) ?? []).length === 1 &&
    !/\b(?:having|limit|offset|over|join|case|with|filter|union)\b/u.test(text) &&
    new RegExp(`\\bgroup\\s+by\\s+(?:\\w+\\.)?${x}\\s*(?:;|order\\b|$)`, "u").test(text) &&
    !/\b(?:data|mes|dia_semana)\b/u.test(where)
  );
}

export type Proof = { call: Input | undefined; source: Result | undefined };

/** Whether the places this result leaves out were counted and found empty. */
export function countsEvents(
  result: Result,
  { x, y, proof }: { x: string; y: string; proof: Proof },
): boolean {
  const { call, source } = proof;
  if (!call || !source || source.name === "calcular" || source.cut || source.partial) return false;
  if (result.partial || !result.additive?.includes(y) || !Array.isArray(call.ids)) return false;
  if (call.ids.length !== 1 || Object.keys(source.filters).some((name) => dated.test(name)))
    return false;
  if (call.motor === "sql") return typeof call.sql === "string" && plainSql(call.sql, x);
  const steps = stepsOf(call.steps);
  return steps !== null && plainSteps(steps, x);
}

/** Whether the read held the whole of that month or day, up to today. */
export function whollyRead(
  key: string,
  { from, to, today }: { from: string | null; to: string | null; today: string },
): boolean {
  const first = key.length === today.length ? key : key + "-01";
  const last = key.length === today.length ? key : `${key}-${String(monthEnd)}`;
  const end = last > today ? today : last;
  if (!from || !to || first > today) return false;
  // The last day a month may have: a read up to the 30th of November holds all of it.
  const reach = to.slice(0, key.length) === key && isMonthEnd(to) ? last : to;
  return from <= first && reach >= end;
}
function isMonthEnd(day: string): boolean {
  const next = new Date(day);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.getUTCDate() === 1;
}
