import type { AnswerEvent, ChatModelId, ResultRequest, ResultWindow } from "@lazuli/api";

/** The server let the conversation go: its results can no longer be read, however often one tries. */
export class ExpiredConversation extends Error {}

/**
 * Where the screen meets the engine. The recorded engine implements it today; the HTTP one takes
 * its place when the assistant is switched on per person, with no change to the screen.
 */
export type AssistantEngine = {
  /**
   * `turn` names this asking. Sent again, it brings back the answer the server has, or the failure
   * `gone` when it has none. `model` is left out by who may not choose one. An answer cut off on the way throws or ends without `done`.
   */
  answer: (
    input: {
      conversation: string;
      turn: string;
      question: string;
      /** Words of this question the person lets Lápis read, from now on in this conversation. */
      release?: readonly string[];
      model?: ChatModelId | undefined;
    },
    signal: AbortSignal,
  ) => AsyncIterable<AnswerEvent>;
  read: (request: ResultRequest, signal: AbortSignal) => Promise<ResultWindow>;
};
