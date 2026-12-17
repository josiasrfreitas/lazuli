import type { JsonValue } from "../catalog/definition.js";
export type Cell = string | number | boolean | null;
export type Row = Record<string, Cell>;
export type Column = {
  name: string;
  type: "text" | "number" | "boolean" | "date";
  unit?: string;
  description?: string;
};
export type Coverage = { id: string; name: string; filters: Record<string, JsonValue> };
export type Result = {
  // Internal only. Never expose join provenance to the model or UI.
  joined?: true;
  // Internal provenance for additive chart tails and table totals, never inferred from a metric alias.
  additive?: string[];
  // Internal only. The source omitted rows that its public coverage cannot describe.
  partial?: true;
  coverage?: Coverage[];
  installments?: string[];
  totals?: Row;
  meaning?: string;
  name: string;
  columns: Column[];
  rows: Row[];
  total: number;
  filters: Record<string, JsonValue>;
  cut: boolean;
  children?: Result[];
};
export type Results = Map<string, Result>;
