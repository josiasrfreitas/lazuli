import type { AppliedPeriod, CellValue, ColumnType, Row } from "./definition.js";

/*
 * What the model receives of a result. Every row always goes to the interface; the model gets
 * the shape (column types, row count, per-column summaries) and, only for a small aggregated
 * result with no person-identifying column, the rows themselves. Measured on the chat-measurement
 * branch (issue #365): one result of 3,030 rows is about 219k tokens as rows and under 500 as a
 * shape, but a shape alone once led the model to read a rise as a fall, so small aggregates go
 * with their rows.
 */

/** The most rows of an aggregated result the model may receive. */
export const MODEL_ROW_LIMIT = 50;
const TOP_VALUES = 5;
const NUMERIC: ReadonlySet<ColumnType> = new Set(["number", "money", "percent"]);
const ADDITIVE: ReadonlySet<ColumnType> = new Set(["number", "money"]);

export type ResultColumn = {
  name: string;
  label: string;
  type: ColumnType;
  identifiesPerson: boolean;
};

export type ColumnSummary = {
  name: string;
  label: string;
  type: ColumnType;
  identifiesPerson: boolean;
  nulls: number;
  min?: number | string;
  max?: number | string;
  sum?: number;
  mean?: number;
  distinct?: number;
  top?: { value: string; rows: number }[];
};

export type ModelView = {
  item: string;
  period: AppliedPeriod;
  rowCount: number;
  /** Whether the interface received fewer rows than the item produced (the call's limit). */
  truncated: boolean;
  columns: ColumnSummary[];
  /** Present only when {@link modelReceivesRows} allows it. */
  rows?: Row[];
};

const HUNDREDTHS = 100;
const round = (value: number): number => Math.round(value * HUNDREDTHS) / HUNDREDTHS;

function numericSummary(cells: CellValue[], type: ColumnType): Partial<ColumnSummary> {
  const numbers = cells.filter((cell): cell is number => typeof cell === "number");
  if (numbers.length === 0) return {};
  const total = numbers.reduce((sum, value) => sum + value, 0);
  return {
    min: Math.min(...numbers),
    max: Math.max(...numbers),
    ...(ADDITIVE.has(type) ? { sum: round(total) } : {}),
    mean: round(total / numbers.length),
  };
}

function byFrequency(left: [string, number], right: [string, number]): number {
  return right[1] - left[1] || left[0].localeCompare(right[0], "pt-BR");
}

function textSummary(texts: string[], column: ResultColumn): Partial<ColumnSummary> {
  const counts = new Map<string, number>();
  for (const text of texts) counts.set(text, (counts.get(text) ?? 0) + 1);
  // A person-identifying column reports how many distinct values it has, and no value at all.
  if (column.identifiesPerson) return { distinct: counts.size };
  const sorted = texts.toSorted();
  return {
    distinct: counts.size,
    ...(column.type === "date" && sorted.length > 0
      ? { min: sorted[0]!, max: sorted.at(-1)! }
      : {}),
    top: [...counts.entries()]
      .toSorted(byFrequency)
      .slice(0, TOP_VALUES)
      .map(([value, rows]) => ({ value, rows })),
  };
}

/** One column's summary, with no value of a person-identifying column. */
export function summarizeColumn(column: ResultColumn, rows: readonly Row[]): ColumnSummary {
  const cells = rows.map((row) => row[column.name] ?? null);
  const present = cells.filter((cell) => cell !== null);
  const base = {
    name: column.name,
    label: column.label,
    type: column.type,
    identifiesPerson: column.identifiesPerson,
    nulls: cells.length - present.length,
  };
  if (column.identifiesPerson) return { ...base, distinct: new Set(present.map(String)).size };
  if (NUMERIC.has(column.type)) return { ...base, ...numericSummary(present, column.type) };
  return { ...base, ...textSummary(present.map(String), column) };
}

/**
 * The single rule for sending rows to the model: the result is aggregated (grouped, not one row
 * per record), has at most {@link MODEL_ROW_LIMIT} rows, and no column identifies a person.
 */
export function modelReceivesRows(result: {
  aggregated: boolean;
  rowCount: number;
  columns: readonly Pick<ResultColumn, "identifiesPerson">[];
}): boolean {
  return (
    result.aggregated &&
    result.rowCount <= MODEL_ROW_LIMIT &&
    !result.columns.some((column) => column.identifiesPerson)
  );
}

/** The model's copy of a result. */
export function modelView(result: {
  item: string;
  period: AppliedPeriod;
  aggregated: boolean;
  truncated: boolean;
  columns: readonly ResultColumn[];
  rows: readonly Row[];
}): ModelView {
  const view: ModelView = {
    item: result.item,
    period: result.period,
    rowCount: result.rows.length,
    truncated: result.truncated,
    columns: result.columns.map((column) => summarizeColumn(column, result.rows)),
  };
  if (modelReceivesRows({ ...result, rowCount: result.rows.length })) view.rows = [...result.rows];
  return view;
}
