import { AssistantLimitError } from "@lazuli/integrations/chat-model";
import { createServiceLogger } from "@lazuli/logging";
import { EngineError } from "./engine-error.js";
import type { LapisEffort } from "./models.js";
import type { AnswerOutcome, AnswerRecord } from "./record.js";
import { APICallError } from "ai";

const firstStatus = 100,
  lastStatus = 599;
const logger = createServiceLogger("web");
const connections = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EPIPE",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_SOCKET",
]);

export type FailureDetails = {
  step: number;
  durationMs: number;
  cause?: string;
  errorClass: string;
  status?: number;
  code?: string;
};

function errorClass(error: Error | null): string {
  if (error instanceof EngineError) return "EngineError";
  if (APICallError.isInstance(error)) return "APICallError";
  if (error instanceof TypeError) return "TypeError";
  if (error instanceof SyntaxError) return "SyntaxError";
  if (error instanceof DOMException) return "DOMException";
  return error ? "Error" : "Unknown";
}

function validStatus(status: number | undefined): status is number {
  return (
    status !== undefined &&
    Number.isInteger(status) &&
    status >= firstStatus &&
    status <= lastStatus
  );
}

function addDetails(current: Error, details: FailureDetails): void {
  if (current instanceof EngineError) details.cause = current.reason;
  if (current instanceof AssistantLimitError)
    details.cause = current.limit === "input" ? "input_limit" : "response_limit";
  if (APICallError.isInstance(current)) {
    const status = current.statusCode;
    if (validStatus(status)) details.status = status;
  }
  if (
    "code" in current &&
    typeof current.code === "string" &&
    (connections.has(current.code) || /^P\d{4}$/u.test(current.code))
  )
    details.code = current.code;
}

// Names, messages, arbitrary codes and provider bodies can all include user input.
export function failureDetails(
  error: Error | null,
  timing: { step: number; startedAt: number },
): FailureDetails {
  const details: FailureDetails = {
    step: timing.step,
    durationMs: Math.round(performance.now() - timing.startedAt),
    errorClass: errorClass(error),
  };
  const seen = new Set<Error>();
  let current = error;
  while (current && !seen.has(current)) {
    seen.add(current);
    if (current !== error) details.cause = errorClass(current);
    addDetails(current, details);
    current = current.cause instanceof Error ? current.cause : null;
  }
  return details;
}

export function logFailure(details: FailureDetails): void {
  logger.error(details, "Assistant answer failed");
}

export type AnswerLog = AnswerRecord & {
  /** The turn's id, the same one the ledger keeps. */
  answer_id: string;
  model: string;
  effort: LapisEffort;
  outcome: AnswerOutcome;
  duration_ms: number;
};
/** Where the line goes; a test may replace it. */
export const answerLog = {
  write(details: AnswerLog): void {
    logger.info(details, "Assistant answer finished");
  },
};
/** Writes the line after the answer and never stops, delays or changes it. */
export function logAnswer(details: AnswerLog): void {
  // A later turn of the event loop, so the stream closes before even a slow logger runs.
  setImmediate(() => {
    try {
      answerLog.write(details);
    } catch {
      return;
    }
  });
}
