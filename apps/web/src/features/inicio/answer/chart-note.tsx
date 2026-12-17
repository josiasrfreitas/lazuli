"use client";

import type { ReactElement } from "react";
import { Tooltip } from "recharts";

import copyPt from "../../../i18n/pt";
import { formatValue } from "../../catalog-blocks/format";
import type {
  ChartBlock,
  ChartSeries,
  ColumnType,
  ResultColumn,
  Row,
} from "../../catalog-blocks/spec";
import { ChartReading, type ReadingRow } from "../../analytics/blocks/charts/chart-reading";
import { TOOLTIP_STYLE } from "../../finance-analytics/chart-shared";

/* What a chart says of the point being read: its name, then each series. */

const CURSOR_OPACITY = 0.5;

/** What turns a row into words. */
export type Words = {
  block: ChartBlock;
  columns: readonly ResultColumn[];
  format: typeof formatValue;
  categoryType: ColumnType;
  colorAt: (index: number, row: Row) => string;
  /** A part beside its value, as a share of the category. */
  share?: ((value: number, whole: number) => string) | undefined;
};

export function typeOf(columns: readonly ResultColumn[], name: string): ColumnType {
  return columns.find((column) => column.name === name)?.type ?? "number";
}

export function valuesOf(rows: readonly Row[], series: readonly ChartSeries[]): number[] {
  return rows.flatMap((row) =>
    series.flatMap((one) => {
      const cell = row[one.column];
      return typeof cell === "number" ? [cell] : [];
    }),
  );
}

/** A rule through a line's point; over a bar it would only cut the bar in two. */
function cursorOf(series: readonly ChartSeries[]): false | { stroke: string } {
  return series.some((one) => one.mark !== "bar") && { stroke: "var(--border-strong)" };
}

/** Every series of one category, and their sum when they are parts of one bar. */
function readingRows(row: Row, { block, columns, format, colorAt, share }: Words): ReadingRow[] {
  const { series, layout } = block;
  const type = typeOf(columns, series[0]?.column ?? "");
  const values = valuesOf([row], series);
  const sum = values.reduce((total, value) => total + value, 0);
  const written = (value: number): string => {
    const text = format({ value, type });
    return share ? `${text} · ${share(value, sum)}` : text;
  };
  const rows = series.map((one, index) => {
    const value = row[one.column];
    return {
      label: one.label ?? one.column,
      value: typeof value === "number" ? written(value) : copyPt.noRecord,
      color: series.length > 1 ? colorAt(index, row) : undefined,
    };
  });
  if (layout !== "stacked" || type === "percent" || values.length === 0) return rows;
  return [...rows, { label: copyPt.total, value: format({ value: sum, type }) }];
}

function pointName(row: Row, { block, categoryType }: Words): string {
  return formatValue({ value: row[block.category] ?? null, type: categoryType });
}

/** The note of a point as one sentence, for who hears the chart. */
export function spoken(row: Row, words: Words): string {
  const values = readingRows(row, words).map(({ label, value }) => `${label}: ${value}`);
  return [pointName(row, words), ...values].join(", ");
}

/** The note of a chart someone asked for: text in the text's color, a dot for each series. */
export function lookTooltip(words: Words): ReactElement {
  const { block } = words;
  return (
    <Tooltip
      content={({ active, payload }) => {
        const row = active ? (payload[0]?.payload as Row | undefined) : undefined;
        if (!row) return null;
        return (
          <div aria-hidden="true">
            <ChartReading rows={readingRows(row, words)} title={pointName(row, words)} />
          </div>
        );
      }}
      cursor={cursorOf(block.series)}
      // A month without a value is still a point to read.
      filterNull={false}
    />
  );
}

export function plainTooltip({ block, columns, format, categoryType }: Words): ReactElement {
  return (
    <Tooltip
      contentStyle={TOOLTIP_STYLE}
      cursor={{ fill: "var(--muted)", fillOpacity: CURSOR_OPACITY }}
      formatter={(value, name) => {
        const one = block.series.find(
          (candidate) => (candidate.label ?? candidate.column) === name,
        );
        return typeof value === "number"
          ? format({ value, type: typeOf(columns, one?.column ?? "") })
          : "";
      }}
      labelFormatter={(value) =>
        formatValue({ value: typeof value === "string" ? value : "", type: categoryType })
      }
    />
  );
}
