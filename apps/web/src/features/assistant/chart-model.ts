import type { AssistantCell as Cell, AssistantColumn as Column, ResultWindow } from "@lazuli/api";

import type { ChartBlock, ResultColumn, Row } from "../catalog-blocks/spec";
import { amount, formatCell, present } from "./columns";
import type { DataPart } from "./turn";

/*
 * A chart part as the product's own chart reads it. The engine names only two columns; the mark
 * follows from them: time runs in a line, everything else stands in bars.
 */

/** Past these the chart stops being readable, and the rest is said in words. */
export const MAX_POINTS = 120;
const MAX_CATEGORIES = 24;
/** Two months are a comparison, not a line. */
const MIN_LINE_POINTS = 3;
const DAY_OR_MONTH = [/^\d{4}-\d{2}$/u, /^\d{4}-\d{2}-\d{2}$/u];

export type ChartRequest = Extract<DataPart, { type: "chart" }>;
export type ChartModel = {
  block: ChartBlock;
  columns: ResultColumn[];
  rows: Row[];
  /** What is measured, in the reader's words. */
  measure: string;
  line: boolean;
  /** How many categories are drawn, and how many the result has. */
  shown: number;
  total: number;
};

function isDate(value: Cell | undefined): boolean {
  return typeof value === "string" && DAY_OR_MONTH.some((pattern) => pattern.test(value));
}

function measureType(measure: Column): "money" | "percent" | "number" {
  const { kind } = present(measure);
  return kind === "money" || kind === "percent" ? kind : "number";
}

function chartRows(
  rows: ResultWindow["rows"],
  { category, measure, time }: { category: Column; measure: Column; time: boolean },
): Row[] {
  return rows.slice(0, time ? MAX_POINTS : MAX_CATEGORIES).map((row) => {
    const label = row[category.name];
    return {
      category: time ? String(label) : formatCell(label, category),
      value: amount(row[measure.name], measure),
    };
  });
}

/** Null when the result cannot be drawn: a column missing, or a measure that is not a number. */
export function chartModel(part: ChartRequest, window: ResultWindow): ChartModel | null {
  const category = window.columns.find((column) => column.name === part.x);
  const measure = window.columns.find((column) => column.name === part.y);
  if (!category || measure?.type !== "number") return null;
  const time = window.rows.length > 0 && window.rows.every((row) => isDate(row[part.x]));
  const rows = chartRows(window.rows, { category, measure, time });
  const line = time && rows.length >= MIN_LINE_POINTS;
  const { label } = present(measure);
  return {
    block: {
      type: "chart",
      result: part.result,
      title: part.title,
      layout: "grouped",
      category: "category",
      series: [{ column: "value", label, mark: line ? "line" : "bar" }],
    },
    columns: [
      {
        name: "category",
        label: present(category).label,
        type: time ? "date" : "category",
        identifiesPerson: false,
      },
      { name: "value", label, type: measureType(measure), identifiesPerson: false },
    ],
    rows,
    measure: label,
    line,
    shown: rows.length,
    total: window.total,
  };
}
