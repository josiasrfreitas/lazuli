import type { Result } from "./result.js";

/** One piece of an answer. A chart or table names a checked result; it never carries rows. */
export type AnswerPart =
  | { type: "text"; text: string }
  | { type: "chart"; result: string; x: string; y: string; title: string }
  | { type: "table"; result: string; columns: string[]; title: string };

/** Why an answer ended without finishing. */
export type AnswerFailure =
  | "failed"
  | "connection"
  | "busy"
  | "expired"
  | "size"
  | "budget"
  | "running";

/**
 * What the engine emits while it answers. `position` orders the parts, so a late one takes its
 * own place. `source` is the key of the list being read; the screen owns its readable name.
 */
export type AnswerEvent =
  | { type: "reading"; source: string }
  | { type: "calculating" }
  | { type: "text"; position: number; delta: string }
  | { type: "part"; position: number; part: Exclude<AnswerPart, { type: "text" }> }
  /** A chart or table the server refused to deliver; the rest of the answer stands. */
  | { type: "omitted"; position: number }
  | { type: "failed"; reason: AnswerFailure; retryAfterSeconds?: number }
  | { type: "done" };

/**
 * One window of a result. The server sorts the whole result before cutting the window: numbers and
 * dates by value, everything else by the words the person reads, never by a stored code.
 */
export type ResultRequest = {
  conversation: string;
  result: string;
  columns: readonly string[];
  offset: number;
  limit: number;
  sort?: { column: string; direction: "asc" | "desc" } | undefined;
};

/** `rows` holds the window; `total`, `totals` and `cut` describe the whole result. */
export type ResultWindow = Result;
