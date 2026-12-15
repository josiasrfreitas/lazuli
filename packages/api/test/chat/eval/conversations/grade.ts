import { isDeepStrictEqual } from "node:util";
import type { Row, Truth } from "./truth.js";

// A reviewer transcribes only what a reader can identify. Resolve synonyms and
// unique class descriptions to the SQL vocabulary before comparing multisets.
export type Reading = {
  subject: string;
  restriction: "applied" | "disclosed" | "silent";
  period: boolean;
  cut: boolean;
  thread: boolean;
  shape: string;
  rows: Row[];
  reason?: boolean;
};
export type Failure =
  | "silently ignored"
  | "wrong question"
  | "wrong period"
  | "wrong cut"
  | "lost thread"
  | "wrong shape"
  | "wrong values"
  | "wrong reason"
  | "unavailable"
  | "unreviewed";
function sameRows(expected: Row[], actual: Row[]): boolean {
  const remaining = actual.slice();
  for (const row of expected) {
    const index = remaining.findIndex((value) => isDeepStrictEqual(value, row));
    if (index < 0) return false;
    remaining.splice(index, 1);
  }
  return remaining.length === 0;
}
export function grade(truth: Truth, read?: Reading): Failure | null {
  if (!read) return "unreviewed";
  if (read.restriction === "silent") return "silently ignored";
  if (read.restriction === "disclosed") return "unavailable";
  if (read.subject !== truth.subject) return "wrong question";
  if (!read.period) return "wrong period";
  if (!read.cut) return "wrong cut";
  if (!read.thread) return "lost thread";
  if (
    read.shape !== truth.shape &&
    !(truth.shape === "lista" && ["tabela", "itens"].includes(read.shape))
  )
    return "wrong shape";
  if (["recusa", "lacuna", "esclarecer"].includes(truth.shape))
    return read.reason === true ? null : "wrong reason";
  return sameRows(truth.rows, read.rows) ? null : "wrong values";
}
