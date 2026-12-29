type EngineCause =
  | "empty_answer"
  | "incomplete_answer"
  | "unknown_reference"
  | "invalid_tool_input"
  | "unknown_tool"
  | "tool_error"
  | "tool_abort"
  | "stream_abort"
  | "deadline"
  | "missing_message";
export class EngineError extends Error {
  constructor(readonly reason: EngineCause) {
    super(reason);
  }
}
