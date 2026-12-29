import type { ResultRequest, ResultWindow as Result } from "@lazuli/api";

import type { AssistantEngine } from "../../../src/features/assistant/engine";
import { assertAccepted } from "./accepted";
import { recordedSteps } from "./answers";
import { recordedResults } from "./results";
import { sortRows } from "./sort";

/*
 * An engine that replays recorded answers over invented results. It calls no model and no server:
 * it lets the screen be built, tested and looked at before the real engine exists.
 */

/** What the recordings answer, as the server would say it. */
export const recordedSubjects = [
  "lista_turmas",
  "lista_parcelas",
  "lista_recebimentos",
  "lista_reposicoes",
];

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

function windowOf(result: Result, { columns, offset, limit, sort }: ResultRequest): Result {
  const column = result.columns.find((one) => one.name === sort?.column);
  const rows =
    sort && column ? sortRows(result.rows, { column, direction: sort.direction }) : result.rows;
  return {
    ...result,
    columns: result.columns.filter((one) => columns.includes(one.name)),
    rows: rows.slice(offset, offset + limit),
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
      assertAccepted(request);
      await pause(PACE_WAIT * pace, signal);
      const result = recordedResults.get(request.result);
      if (!result) throw new Error("Unknown recorded result.");
      return windowOf(result, request);
    },
  };
}
