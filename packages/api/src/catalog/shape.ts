import { civilDateSchema } from "@lazuli/validators";
import type { AppliedPeriod, CellValue, ColumnType, Row } from "./definition.js";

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
  controlled?: true;
};

export type ColumnSummary = {
  name?: string;
  label: string;
  type: ColumnType;
  identifiesPerson?: boolean;
  nulls: number;
  min?: number | string;
  max?: number | string;
  sum?: number;
  mean?: number;
  distinct?: number;
  top?: { value: string; rows: number }[];
};

export type ModelView = {
  withheld?: number;
  totals?: Record<string, number>;
  unavailable?: string[];
  item: string;
  period:
    | Exclude<AppliedPeriod, { kind: "semester" }>
    | { kind: "semester"; start: string; end: string };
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

function validMonth(value: string): boolean {
  return typeof value === "string" && /^\d{4}-(?:0[1-9]|1[0-2])$/u.test(value);
}

function validDay(value: string): boolean {
  return typeof value === "string" && civilDateSchema.safeParse(value).success;
}

function privateValues(column: ResultColumn): boolean {
  if (column.identifiesPerson !== false) return true;
  if (column.type === "category") return column.controlled !== true;
  return column.type !== "date" && !NUMERIC.has(column.type);
}

// Never forward a spread of the source object. New period fields and row keys are private.
function modelPeriod(period: AppliedPeriod): ModelView["period"] {
  if (period.kind === "semester" && validDay(period.start) && validDay(period.end))
    return { kind: "semester", start: period.start, end: period.end };
  if (period.kind === "months" && validMonth(period.from) && validMonth(period.to))
    return { kind: "months", from: period.from, to: period.to };
  return { kind: "none" };
}

function modelCell(column: ResultColumn, cell: CellValue | undefined): CellValue {
  if (column.type === "date")
    return typeof cell === "string" && (validMonth(cell) || validDay(cell)) ? cell : null;
  if (NUMERIC.has(column.type))
    return typeof cell === "number" && Number.isFinite(cell) ? cell : null;
  return typeof cell === "string" ? cell : null;
}

/** Free text and identifying values must also stay out of extrema and top values. */
export function summarizeColumn(column: ResultColumn, rows: readonly Row[]): ColumnSummary {
  return summarizeCells(
    column,
    rows.map((row) => modelCell(column, row[column.name])),
  );
}

function summarizeCells(column: ResultColumn, cells: CellValue[]): ColumnSummary {
  const present = cells.filter((cell) => cell !== null);
  const base = {
    name: column.name,
    label: column.label,
    type: column.type,
    identifiesPerson: column.identifiesPerson,
    nulls: cells.length - present.length,
  };
  if (privateValues(column)) return { ...base, distinct: new Set(present.map(String)).size };
  if (NUMERIC.has(column.type)) return { ...base, ...numericSummary(present, column.type) };
  return { ...base, ...textSummary(present.map(String), column) };
}

type ModelResult = {
  aggregated: boolean;
  nonAdditive?: readonly string[];
  columns: readonly ResultColumn[];
  rows: readonly Row[];
};

function permitsDetail(result: ModelResult): boolean {
  return result.aggregated && !result.columns.some(privateValues);
}

export function modelReceivesRows(result: ModelResult): boolean {
  return result.rows.length <= MODEL_ROW_LIMIT && permitsDetail(result);
}

function modelColumn(
  column: ResultColumn,
  result: ModelResult & { detail: boolean },
): ColumnSummary {
  const summary = summarizeColumn(column, result.rows);
  if (!result.detail) return { label: column.label, type: column.type, nulls: summary.nulls };
  if (result.nonAdditive?.includes(column.name)) {
    delete summary.sum;
    delete summary.mean;
  }
  return summary;
}

/** Summaries always cover all rows, so a top-one request cannot isolate a teacher's metrics. */
export function modelView(
  result: ModelResult & {
    item: string;
    period: AppliedPeriod;
    limit?: number;
    includeAllGroups?: boolean;
  },
): ModelView {
  const projection = { ...result, detail: permitsDetail(result) };
  const columns = result.columns.map((column) => modelColumn(column, projection));
  const view: ModelView = {
    item: result.item,
    period: modelPeriod(result.period),
    rowCount: result.rows.length,
    truncated: result.limit !== undefined && result.limit < result.rows.length,
    columns,
  };
  if (result.includeAllGroups && result.aggregated && !projection.detail) {
    view.withheld = result.rows.length;
    view.totals = Object.fromEntries(
      result.columns.flatMap((column) => {
        if (privateValues(column) || result.nonAdditive?.includes(column.name)) return [];
        const sum = summarizeColumn(column, result.rows).sum;
        return sum === undefined ? [] : [[column.name, sum]];
      }),
    );
  }
  if (result.includeAllGroups ? projection.detail : modelReceivesRows(result)) {
    view.rows = result.rows
      .slice(0, result.limit)
      .map((row) =>
        Object.fromEntries(
          result.columns.map((column) => [column.name, modelCell(column, row[column.name])]),
        ),
      );
  }
  return view;
}
