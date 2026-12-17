import type { JsonValue } from "../../src/catalog/definition.js";
import { calculate } from "../../src/assistant/calculation/index.js";
import type { Result, Row } from "../../src/assistant/result.js";
import type { Proof } from "./layers-zero.js";

/*
 * The mean of the months is the mean of whole months: half a month pulls it down for no reason a
 * person would agree with. When a level or a flat line is a mean taken over months that include the
 * one under way, the same calculation runs again without that month. Nothing is worked out here in
 * another way, and what cannot be told apart stays as the model calculated it.
 */

const month = /^\d{4}-\d{2}$/u;
const mean = /\bavg\s*\(|:\s*"?avg:|"avg:/iu;
/** `SUM(x) / 6` would still divide by six with a month less. */
const typedCount = /\/\s*\d{1,2}(?:\.0+)?\b(?!\.)/u;
const groupsMonths = /\bgroup\s+by\b[^()]*\b(?:mes|\w+\.mes)\b/iu;

/** The column of months of what the mean was taken over, when it holds the month under way. */
function monthColumn(source: Result, current: string): string | undefined {
  return source.columns.find(({ name }) => {
    const cells = source.rows.map((row) => row[name] ?? null);
    return (
      cells.includes(current) &&
      cells.every((cell) => cell === null || (typeof cell === "string" && month.test(cell)))
    );
  })?.name;
}
/** The one value of a column that has only one, as a mean repeated at every month. */
export function flat(rows: readonly Row[], column: string): number | null {
  const [first] = rows;
  const value = first?.[column];
  if (typeof value !== "number") return null;
  return rows.every((row) => row[column] === value) ? value : null;
}
function formula({ sql, steps }: Record<string, JsonValue>): string {
  if (typeof sql === "string") return sql;
  return typeof steps === "string" ? steps : JSON.stringify(steps ?? null);
}

export async function meanOfWholeMonths(
  result: Result,
  { y, proof, current }: { y: string; proof: Proof; current: string },
): Promise<number | null> {
  const { call, source } = proof;
  const before = flat(result.rows, y);
  if (before === null || !call || !source || !Array.isArray(call.ids)) return null;
  const [id] = call.ids;
  const text = formula(call);
  if (call.ids.length !== 1 || typeof id !== "string" || !mean.test(text)) return null;
  const column = monthColumn(source, current);
  if (!column || typedCount.test(text)) return null;
  const once = new Set(source.rows.map((row) => row[column])).size === source.rows.length;
  // The mean of listed rows is a mean of rows, and those of this month are whole.
  if (!once && !groupsMonths.test(text)) return null;
  const rows = source.rows.filter((row) => row[column] !== current);
  const { totals: _stale, ...rest } = source;
  const whole: Result = { ...rest, rows, total: rows.length };
  try {
    const again = await calculate(call, {
      results: new Map([[id, whole]]),
      engine: "ladder",
      groups: new Map(),
    });
    const after = flat(again.rows, y);
    return after === before ? null : after;
  } catch {
    return null;
  }
}
