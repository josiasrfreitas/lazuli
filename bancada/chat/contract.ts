export type Cell = string | number | boolean | null;
export type Row = Record<string, Cell>;
export type Column = {
  name: string;
  type: "text" | "number" | "boolean" | "date";
  unit?: string;
  description?: string;
};
export type Coverage = { id: string; name: string; filters: Record<string, unknown> };
export type Result = {
  group?: { child?: boolean; readAt: string[]; unit: string; history: Record<string, string> };
  coverage?: Coverage[];
  parcelas?: string[];
  totals?: Row;
  meaning?: string;
  name: string;
  columns: Column[];
  rows: Row[];
  total: number;
  filters: Record<string, unknown>;
  cut: boolean;
  children?: Result[];
};
export type Results = Map<string, Result>;
export type Engine = "sql" | "steps" | "ladder";
export type Calcular = (
  input: Record<string, unknown>,
  results: Results,
  engine: Engine,
  groups?: ReadonlyMap<string, ReadonlySet<string>>,
) => Promise<Result> | Result;
export type Turn = {
  executionFailed?: true;
  referenceIssue?:
    | "private-label"
    | "result-id"
    | "unlabelled-id"
    | "unknown-reference"
    | "word-number";
  requests?: unknown[];
  transcricao?: { checked: number; misses: number[] };
  question: string;
  answer: string;
  calls: {
    tool: string;
    step?: number;
    input: unknown;
    id?: string;
    total?: number;
    result?: Pick<
      Result,
      "rows" | "columns" | "cut" | "total" | "filters" | "meaning" | "coverage"
    >;
    error?: string;
    ms: number;
  }[];
  ms: number;
  timings?: {
    firstMs: number | null;
    stepMs: number;
    headersMs?: number;
    reasoningTokens?: number;
    outputTokens?: number;
  }[];
  inputTokens?: number;
  cachedTokens?: number;
  promptTokens?: Record<string, number>;
  cost: number;
};
