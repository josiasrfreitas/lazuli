import type { AnswerEvent, ResultRequest, ResultWindow } from "@lazuli/api";

/** The server let the conversation go: its results can no longer be read, however often one tries. */
export class ExpiredConversation extends Error {}

/**
 * Where the screen meets the engine. The recorded engine implements it today; the HTTP one takes
 * its place when the assistant is switched on per person, with no change to the screen.
 */
export type AssistantEngine = {
  /** `turn` names this asking: the same asking sent twice keeps it, a new try takes another. */
  answer: (
    input: { conversation: string; turn: string; question: string },
    signal: AbortSignal,
  ) => AsyncIterable<AnswerEvent>;
  read: (request: ResultRequest, signal: AbortSignal) => Promise<ResultWindow>;
};
