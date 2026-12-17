import type { AssistantResult as Result, ResultRequest, AssistantRow as Row } from "@lazuli/api";

import type { AssistantEngine } from "../engine";
import { recordedSteps } from "./answers";
import { recordedResults } from "./results";

/*
 * An engine that replays recorded answers over invented results. It calls no model and no server:
 * it lets the screen be built, tested and looked at before the real engine exists.
 */

const PACE_MS = 45;
/** A read takes a moment, so the waiting state of a part can be seen. */
const PACE_WAIT = 10;

function pause(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stopped = (): void => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stopped);
      resolve();
    }, milliseconds);
    if (signal.aborted) stopped();
    else signal.addEventListener("abort", stopped, { once: true });
  });
}

function sortRows(rows: readonly Row[], sort: ResultRequest["sort"]): readonly Row[] {
  if (!sort) return rows;
  const sign = sort.direction === "desc" ? -1 : 1;
  return rows.toSorted((left, right) => {
    const first = left[sort.column] ?? null;
    const second = right[sort.column] ?? null;
    return typeof first === "number" && typeof second === "number"
      ? sign * (first - second)
      : sign * String(first).localeCompare(String(second), "pt-BR");
  });
}

function windowOf(result: Result, { columns, offset, limit, sort }: ResultRequest): Result {
  return {
    ...result,
    columns: result.columns.filter((column) => columns.includes(column.name)),
    rows: sortRows(result.rows, sort).slice(offset, offset + limit),
  };
}

export function recordedEngine(pace = PACE_MS): AssistantEngine {
  return {
    async *answer({ question }, signal) {
      for (const step of recordedSteps(question)) {
        await pause(step.wait * pace, signal);
        if (step.event) yield step.event;
      }
    },
    async read(request, signal) {
      await pause(PACE_WAIT * pace, signal);
      const result = recordedResults.get(request.result);
      if (!result) throw new Error("Unknown recorded result.");
      return windowOf(result, request);
    },
  };
}
