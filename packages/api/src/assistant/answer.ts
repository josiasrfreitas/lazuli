import type { LapisEffort } from "./models.js";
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
  "stacked-100",
  "combo",
  "heatmap",
] as const;
export type ChartForm = (typeof chartForms)[number];

export type PartWidth = "full" | "half";
export type ChartStyle = {
  sort: "as-given" | "value-desc" | "value-asc" | "label";
  /** Keep the first N categories after sorting. Sum the rest into Outros. */
  top: number | null;
  labels: "none" | "value" | "percent" | "both";
  legend: "auto" | "hidden";
  highlight: string[];
  reference: "mean" | "median" | null;
  palette: "categorical" | "sequential" | "status";
  subtitle: string | null;
};
export type TableStyle = {
  sort: { column: string; direction: "asc" | "desc" } | null;
  rows: number | null;
  totals: string[];
  bars: string[];
  emphasis: string | null;
  groupBy: string | null;
  density: "normal" | "compact";
};
/** Values and differences are server projections in the original column unit. */
export type NumberValue = {
  result: string;
  column: string;
  label: string;
  value: number;
  unit: string | null;
};
export type NumberItem = NumberValue & { compare: NumberValue | null; difference: number | null };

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
      width: PartWidth;
      style: ChartStyle | null;
      /** Calculated from all y values on the server when reference is set. */
      referenceValue?: number;
      /** What each measure adds up to in the whole result; absent when it cannot be added up. */
      measureTotals?: Record<string, number>;
      /** How many series of the split are drawn by name, the largest, when the rest is added up. */
      foldedSeries?: { shown: number; total: number };
    }
  | {
      type: "table";
      result: string;
      columns: string[];
      title: string;
      width: PartWidth;
      style: TableStyle | null;
      totalValues?: Record<string, number>;
    }
  | { type: "numbers"; width: PartWidth; items: NumberItem[] };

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
  /** Nothing the assistant reads is open to this person. */
  | "sources";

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
  | { type: "text"; position: number; delta: string }
  | { type: "part"; position: number; part: Exclude<AnswerPart, { type: "text" }> }
  /** A chart or table the server refused to deliver; the rest of the answer stands. */
  | { type: "omitted"; position: number }
  | { type: "failed"; reason: AnswerFailure; retryAfterSeconds?: number }
  /** What the answer did, only for the developer's account and never stored. */
  | { type: "details"; details: AnswerDetails }
  /** Who answered and with how much thought, told only to who may choose it. A repeated answer
   * no longer knows its effort. */
  | { type: "done"; model?: string; effort?: LapisEffort };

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
