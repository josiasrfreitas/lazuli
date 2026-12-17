type EngineCause =
  | "empty_answer"
  | "incomplete_answer"
  | "unknown_reference"
  | "interrupted"
  | "missing_message";
export class EngineError extends Error {
  constructor(readonly reason: EngineCause) {
    super(reason);
  }
}
