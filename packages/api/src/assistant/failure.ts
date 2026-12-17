import type { AnswerFailure } from "./answer.js";
export class AssistantError extends Error {
  constructor(readonly reason: AnswerFailure) {
    super(reason);
  }
}
