import type {
  AssistantCell as Cell,
  AssistantColumn as Column,
  AssistantResult as Result,
  AssistantRow as Row,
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

export const recordedResults: ReadonlyMap<string, Result> = new Map(
  (recorded as Recorded[]).map((one) => [one.name, resultOf(one)]),
);
