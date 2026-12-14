/*
 * The composable block specification, mirrored as types from the measurement experiment
 * (`packages/api/src/chat/measurement/blocks.ts` on `chat-medicao-tokens`). A specification names a
 * result and its columns; the interface binds the rows. The prototype holds fictional rows.
 */

export type ColumnType = "number" | "money" | "percent" | "date" | "category" | "text";
export type CellValue = string | number | null;
export type Row = Readonly<Record<string, CellValue>>;

export type ResultColumn = { name: string; label: string; type: ColumnType };

/** A read of the catalog, as `run.ts` returns it: rows, a refusal or an invalid request. */
export type CatalogResult =
  | { status: "ok"; columns: ResultColumn[]; rows: Row[]; period: string }
  | { status: "denied"; dataClass: DeniedClass }
  | { status: "invalid"; message: string };

export type DeniedClass = "revenue-totals" | "teacher-performance" | "staff-records" | "expenses";

type Where = { column: string; op: "=" | "!=" | "<" | "<=" | ">" | ">="; value: string | number }[];

export type Aggregate = "sum" | "mean" | "min" | "max" | "count" | "first" | "last" | "change_pct";

export type ChartSeries = {
  column: string;
  mark: "bar" | "line" | "area";
  axis?: "left" | "right";
  label?: string;
};

export type ChartBlock = {
  type: "chart";
  result: string;
  title?: string;
  /** The category column; `x` in the chat block spec. */
  category: string;
  series: ChartSeries[];
  layout?: "grouped" | "stacked";
  where?: Where;
};

export type StatBlock = {
  type: "stat";
  result: string;
  label: string;
  column: string;
  aggregate: Aggregate;
  where?: Where;
  comparison?: {
    result: string;
    column: string;
    aggregate: Aggregate;
    label: string;
    where?: Where;
  };
};

export type TableBlock = {
  type: "table";
  result: string;
  title?: string;
  columns: string[];
  sortBy?: { column: string; direction: "asc" | "desc" };
  limit?: number;
};

export type TextBlock = { type: "text"; text: string };

export type Block = ChartBlock | StatBlock | TableBlock | TextBlock;

/** Results by id, as the interface holds them when it renders a specification. */
export type Results = Readonly<Record<string, CatalogResult>>;

function matches(row: Row, condition: Where[number]): boolean {
  const cell = row[condition.column];
  if (cell === null || cell === undefined) return false;
  switch (condition.op) {
    case "=": {
      return cell === condition.value;
    }
    case "!=": {
      return cell !== condition.value;
    }
    case "<": {
      return cell < condition.value;
    }
    case "<=": {
      return cell <= condition.value;
    }
    case ">": {
      return cell > condition.value;
    }
    case ">=": {
      return cell >= condition.value;
    }
  }
}

export function filterRows(rows: readonly Row[], where: Where | undefined): Row[] {
  if (where === undefined || where.length === 0) return [...rows];
  return rows.filter((row) => where.every((condition) => matches(row, condition)));
}

const PERCENT = 100;

function numbers(rows: readonly Row[], column: string): number[] {
  return rows.flatMap((row) => {
    const value = row[column];
    return typeof value === "number" ? [value] : [];
  });
}

/** The value a stat block shows, computed from the rows. */
export function statValue(input: {
  rows: readonly Row[];
  column: string;
  aggregate: Aggregate;
}): number | null {
  if (input.aggregate === "count") return input.rows.length;
  const values = numbers(input.rows, input.column);
  if (values.length === 0) return null;
  const sum = values.reduce((total, value) => total + value, 0);
  const first = values[0] ?? 0;
  const last = values.at(-1) ?? 0;
  const byAggregate: Record<Exclude<Aggregate, "count">, number | null> = {
    sum,
    mean: sum / values.length,
    min: Math.min(...values),
    max: Math.max(...values),
    first,
    last,
    change_pct: first === 0 ? null : ((last - first) / first) * PERCENT,
  };
  return byAggregate[input.aggregate];
}

/** The `ok` result a block names, or the refusal that replaces it. */
export function resultOf(results: Results, id: string): CatalogResult {
  return results[id] ?? { status: "invalid", message: `Resultado "${id}" não existe.` };
}
