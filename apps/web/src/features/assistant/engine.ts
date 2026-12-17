import type { AnswerEvent, ResultRequest, ResultWindow } from "@lazuli/api";

/** The server let the conversation go: its results can no longer be read, however often one tries. */
export class ExpiredConversation extends Error {}

/**
 * Where the screen meets the engine. The recorded engine implements it today; the HTTP one takes
 * its place when the assistant is switched on per person, with no change to the screen.
 */
export type AssistantEngine = {
  /**
   * `turn` names this asking. Sent again, it brings back the answer the server has, or the failure
   * `connection` when it has none. An answer cut off on the way throws or ends without `done`.
   */
  answer: (
    input: { conversation: string; turn: string; question: string },
    signal: AbortSignal,
  ) => AsyncIterable<AnswerEvent>;
  read: (request: ResultRequest, signal: AbortSignal) => Promise<ResultWindow>;
};
