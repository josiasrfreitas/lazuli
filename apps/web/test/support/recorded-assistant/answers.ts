import type { AnswerEvent } from "@lazuli/api";

import recorded from "./answers.json";
import { recordedResults, withTotals } from "./results";

/*
 * Recorded answers, chosen by a word of the question; the last one takes any other question. The
 * four examples of the opening are here, and so is each state the screen must survive: "erro",
 * "falha", "vazia", "demora" and "incompleta". Each chart form has a word too: "anel", "pizza",
 * "colunas", "professor" (bars lying down), "empilhadas", "linha" and "área".
 */

/** An event, and how many paces pass before it. A step without an event only waits. */
export type Step = { wait: number; event: AnswerEvent | null };
type Recorded = { when: string; events: (AnswerEvent | { type: "hold" })[] };

const FIRST_WORD = 8;
const SHORT = 3;
/** Long enough to see the screen admit that it is slow. */
const HELD = 400;
const WAITS = new Map([
  ["calculating", FIRST_WORD],
  ["reading", FIRST_WORD],
]);

/** Text goes out a word at a time, as a model writes it. */
function stepsOf(event: Recorded["events"][number]): Step[] {
  if (event.type === "hold") return [{ wait: HELD, event: null }];
  if (event.type === "part" && event.part.type === "chart") {
    const part = withTotals(event.part, recordedResults.get(event.part.result));
    return [{ wait: SHORT, event: { ...event, part } }];
  }
  if (event.type !== "text") return [{ wait: WAITS.get(event.type) ?? SHORT, event }];
  return (event.delta.match(/\S+\s*/gu) ?? []).map((delta, index) => ({
    wait: index === 0 ? FIRST_WORD : 1,
    event: { ...event, delta },
  }));
}

export function recordedSteps(question: string): Step[] {
  const asked = question.toLocaleLowerCase("pt-BR");
  const answer = (recorded as Recorded[]).find((one) => asked.includes(one.when));
  return (answer?.events ?? []).flatMap((event) => stepsOf(event));
}
