import type {
  AnswerEvent,
  ChatModelId,
  LapisEffort,
  ResultRequest,
  ResultWindow,
} from "@lazuli/api";

/** The server let the conversation go: its results can no longer be read, however often one tries. */
export class ExpiredConversation extends Error {}

/** What answers the next question, for who may choose it. */
export type Choice = Pick<Parameters<AssistantEngine["answer"]>[0], "model" | "effort">;

/**
 * Where the screen meets the engine. The recorded engine implements it today; the HTTP one takes
 * its place when the assistant is switched on per person, with no change to the screen.
 */
export type AssistantEngine = {
  /**
   * `turn` names this asking. Sent again, it brings back the answer the server has, or the failure
   * `gone` when it has none. `model` and `effort` are left out by who may not choose them. An answer cut off on the way throws or ends without `done`.
   */
  answer: (
    input: {
      conversation: string;
      turn: string;
      question: string;
      model?: ChatModelId | undefined;
      effort?: LapisEffort | undefined;
    },
    signal: AbortSignal,
  ) => AsyncIterable<AnswerEvent>;
  read: (request: ResultRequest, signal: AbortSignal) => Promise<ResultWindow>;
};
