import { isDeepStrictEqual } from "node:util";
import { readSource } from "../../src/assistant/sources/index.js";
import type { Result } from "../../src/assistant/result.js";

type Call = {
  input: Parameters<typeof readSource>[1];
  result?: Omit<Result, "name">;
  error?: string;
};

// Recordings retain at most three rows. Check those and the entire independently
// re-executed fixture read. Never include cell values or tool arguments in failures.
export async function compareRead(
  session: Parameters<typeof readSource>[0],
  { call, expected }: { call: Call; expected: Result | string },
): Promise<{ recorded: boolean; full: boolean }> {
  const reply = await readSource(session, call.input);
  if (reply.status !== "ok") {
    return { recorded: reply.message === call.error, full: expected === reply.message };
  }
  const result = reply.result;
  const sample = {
    rows: result.rows.slice(0, 3),
    columns: result.columns,
    cut: result.cut,
    total: result.total,
    filters: result.filters,
    meaning: result.meaning,
  };
  return {
    recorded: isDeepStrictEqual(sample, call.result),
    full: isDeepStrictEqual(result, expected),
  };
}
