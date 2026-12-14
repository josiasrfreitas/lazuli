import copyPt from "../../i18n/pt";
import { formatMessage } from "../../i18n/format-message";
import type { RouterOutputs } from "@lazuli/api";

/*
 * The block specification: how an answer or a fixed view is drawn from read-catalog results.
 * Shared by the Analytics page and, later, the Início chat (issue #365).
 *
 * A specification names results by id and their columns; it never carries rows. The interface
 * binds each id to what `catalog.run` returned (`Results`) and renders:
 *
 * - `stat`: one number computed from a result's rows with an aggregate (`sum`, `mean`, `min`,
 *   `max`, `count`, `first`, `last`, `change_pct`), optionally filtered by `where` and compared
 *   with another stat, stated in words. Use `sum` only for additive columns (people, money) and
 *   `first`/`last` for a value the catalog already computed: a block must not invent a number the
 *   catalog does not give.
 * - `chart`: bar, line and area `series` over one `category` column, on one or two value axes,
 *   `grouped` or `stacked`.
 * - `table`: some columns of a result, optionally sorted and limited.
 * - `text`: a paragraph.
 *
 * The chart's category key is `category` here and `x` in the chat's block spec (branch
 * `chat-medicao-tokens`, `packages/api/src/chat/measurement/blocks.ts`); the name satisfies the
 * identifier-length rule. A chat adapter maps `x` to `category`; every other field is the same.
 *
 * A block whose result is not `ok` renders the typed refusal (`denied`, `invalid`) or the error in
 * its place, with wording from `result-states.tsx`, never from the model.
 */

export type CatalogResult = RouterOutputs["catalog"]["run"];
export type OkResult = Extract<CatalogResult, { status: "ok" }>;
export type DeniedClass = Extract<CatalogResult, { status: "denied" }>["dataClass"];
export type ResultColumn = OkResult["columns"][number];
export type ColumnType = ResultColumn["type"];
export type Row = OkResult["rows"][number];
export type CellValue = Row[string];

export type Where = {
  column: string;
  op: "=" | "!=" | "<" | "<=" | ">" | ">=";
  value: string | number;
}[];

export type Aggregate = "sum" | "mean" | "min" | "max" | "count" | "first" | "last" | "change_pct";

export type ChartSeries = {
  column: string;
  mark: "bar" | "line" | "area";
  axis?: "left" | "right" | undefined;
  label?: string | undefined;
};

export type ChartBlock = {
  type: "chart";
  result: string;
  title?: string | undefined;
  /** The category column; `x` in the chat block spec. */
  category: string;
  series: ChartSeries[];
  layout?: "grouped" | "stacked" | undefined;
  where?: Where | undefined;
};

export type StatBlock = {
  type: "stat";
  result: string;
  label: string;
  column: string;
  aggregate: Aggregate;
  where?: Where | undefined;
  comparison?:
    | undefined
    | {
        result: string;
        column: string;
        aggregate: Aggregate;
        label: string;
        where?: Where | undefined;
      };
};

export type TableBlock = {
  type: "table";
  result: string;
  title?: string | undefined;
  columns: string[];
  sortBy?: undefined | { column: string; direction: "asc" | "desc" };
  limit?: number | undefined;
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

/** The result a block names, or the `invalid` that replaces a missing one. */
export function resultOf(results: Results, id: string): CatalogResult {
  return (
    results[id] ?? { status: "invalid", message: formatMessage(copyPt.analyticsMissingResult, id) }
  );
}

/** Whether a row holds no number other than zero, ignoring `keys` (a year, an id). */
function blankRow(row: Row, keys: readonly string[]): boolean {
  return Object.entries(row).every(
    ([name, cell]) => keys.includes(name) || typeof cell !== "number" || cell === 0,
  );
}

/**
 * Whether every result is `ok` with nothing recorded: no row, or rows whose numbers are all zero
 * (a year before the school used the system). The view says so instead of drawing zeros.
 * `keys` names, per result id, numeric columns that identify a row rather than measure it.
 */
export function allEmpty(
  results: Results,
  keys: Readonly<Record<string, readonly string[]>> = {},
): boolean {
  const entries = Object.entries(results);
  return (
    entries.length > 0 &&
    entries.every(
      ([id, result]) =>
        result.status === "ok" && result.rows.every((row) => blankRow(row, keys[id] ?? [])),
    )
  );
}
