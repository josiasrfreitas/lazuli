import type {
  AssistantCell as Cell,
  AssistantColumn as Column,
  AssistantRow as Row,
  AnswerEvent,
  ResultWindow as Result,
} from "@lazuli/api";

import recorded from "./results.json";

/* Invented results for the recorded answers. Nobody here exists and no number comes from a school. */

type Recorded = {
  name: string;
  columns: Column[];
  /** Each row as a list of cells, in the order of the columns. */
  rows: Cell[][];
  totals?: Row;
  cut: boolean;
};

function resultOf({ rows, ...rest }: Recorded): Result {
  return {
    ...rest,
    rows: rows.map((row) =>
      Object.fromEntries(rest.columns.map((column, index) => [column.name, row.at(index) ?? null])),
    ),
    total: rows.length,
    filters: {},
  };
}

type Part = Extract<AnswerEvent, { type: "part" }>["part"];
type ChartPart = Extract<Part, { type: "chart" }>;

/** A chart as the server sends it, with what its measures add up to; every one here is a sum. */
export function withTotals<One extends Pick<ChartPart, "y"> & Partial<ChartPart>>(
  part: One,
  result: Result | undefined,
): One {
  if (!result) return part;
  const totals = [part.y, ...(part.extra ?? [])].map((name) => [
    name,
    result.rows.reduce((sum, row) => sum + Number(row[name] ?? 0), 0),
  ]);
  return { ...part, measureTotals: Object.fromEntries(totals) as Record<string, number> };
}

export const recordedResults: ReadonlyMap<string, Result> = new Map(
  (recorded as Recorded[]).map((one) => [one.name, resultOf(one)]),
);
