import type { AnswerEvent, ResultRequest, ResultWindow } from "@lazuli/api";

/**
 * Where the screen meets the engine. The recorded engine implements it today; the HTTP one takes
 * its place when the assistant is switched on per person, with no change to the screen.
 */
export type AssistantEngine = {
  answer: (
    input: { conversation: string; question: string },
    signal: AbortSignal,
  ) => AsyncIterable<AnswerEvent>;
  read: (request: ResultRequest, signal: AbortSignal) => Promise<ResultWindow>;
};
