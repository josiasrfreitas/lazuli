import type { ShownColumn } from "./presentation.js";
import type { Result } from "./result.js";

export const chartForms = [
  "bar",
  "bar-horizontal",
  "stacked",
  "line",
  "area",
  "ring",
  "pie",
] as const;
export type ChartForm = (typeof chartForms)[number];

/** One piece of an answer. A chart or table names a checked result; it never carries rows. */
export type AnswerPart =
  | { type: "text"; text: string }
  | {
      type: "chart";
      result: string;
      x: string;
      y: string;
      title: string;
      form: ChartForm;
      extra: string[];
      split: string | null;
    }
  | { type: "table"; result: string; columns: string[]; title: string };

/** Why an answer ended without finishing. */
export type AnswerFailure =
  | "failed"
  | "connection"
  /** The repeated turn ended without a stored answer. */
  | "gone"
  | "busy"
  | "expired"
  | "size"
  | "budget"
  | "running"
  /** The lists that tell a name from a word are missing: nothing may be asked without them. */
  | "names_unavailable"
  /** The person asked to let through something that never may be. */
  | "release_refused"
  /** Nothing the assistant reads is open to this person. */
  | "sources";

/** Something of the question the model did not see. A contact, document or address stays hidden. */
export type HiddenTerm = { text: string; releasable: boolean };

/**
 * What the engine emits while it answers. `position` orders the parts, so a late one takes its
 * own place. `source` is the key of the list being read and `subject` what it is about, in the
 * person's words.
 */
/** One call of a tool as the model made it: its input already holds pseudonyms, never a name. */
export type ToolDetail = {
  tool: "read" | "calculate";
  /** The input the model sent, as JSON: the list and its filters, or the SQL or steps. */
  input: string;
  outcome: "ok" | "refused" | "failed" | "schema";
  code?: string;
  /** What the model was told when the call did not give rows. */
  message?: string;
  rows?: number;
  duration_ms: number;
};
export type AnswerDetails = {
  steps: number;
  repair?: string;
  delivered?: number;
  fallback: boolean;
  pieces: { attempt: number; type: string; outcome: string; code?: string }[];
  tools: ToolDetail[];
};
export type AnswerEvent =
  | { type: "reading"; source: string; subject?: string }
  | { type: "calculating" }
  /** Goes only to who asked; no log and no stored conversation keeps it. */
  | { type: "hidden"; terms: HiddenTerm[] }
  | { type: "text"; position: number; delta: string }
  | { type: "part"; position: number; part: Exclude<AnswerPart, { type: "text" }> }
  /** A chart or table the server refused to deliver; the rest of the answer stands. */
  | { type: "omitted"; position: number }
  | { type: "failed"; reason: AnswerFailure; retryAfterSeconds?: number }
  /** What the answer did, only for the developer's account and never stored. */
  | { type: "details"; details: AnswerDetails }
  /** `model` is the one that answered, told only to who may choose it. */
  | { type: "done"; model?: string };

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

/**
 * `rows` holds the window; `total`, `totals` and `cut` describe the whole result. Each column says
 * how it and its codes are read; without a label, the screen reads the column's name.
 */
export type ResultWindow = Omit<Result, "columns"> & { columns: ShownColumn[] };
