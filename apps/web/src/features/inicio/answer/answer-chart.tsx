"use client";

import type { ReactElement } from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  LabelList,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { ChartLegend, TOOLTIP_STYLE } from "~/features/finance-analytics/chart-shared";

import { formatAxis, formatValue, tick } from "../../catalog-blocks/format";
import type {
  ChartBlock,
  ChartSeries,
  ColumnType,
  ResultColumn,
  Row,
} from "../../catalog-blocks/spec";
import { drawIn, useChartMotion } from "../../catalog-blocks/use-motion";
import { axisDomain, chartShape, orderRows, type Domain } from "./chart-rules";

/*
 * The chart of an answer or a pinned view, a sibling of `catalog-blocks/block-chart.tsx` that adds
 * the Início's rules (`chart-rules.ts`): categories in their natural order, a value axis that makes
 * differences readable, bars that turn horizontal for many or long categories, ticks that thin out
 * for 24 months, values written on nearly equal bars. Loaded on demand (`next/dynamic`), so a page
 * without a chart never downloads recharts. Should move into `block-chart.tsx` once PR 384 lands.
 */

const SERIES_COLORS = [
  "var(--chart-1)",
  "var(--chart-gold)",
  "var(--chart-3)",
  "var(--muted-foreground)",
];
const BAR_RADIUS = 3;
const MAX_BAR = 28;
const AXIS_WIDTH = 52;
const FONT_SIZE = 12;
const LINE_WIDTH = 2;
const DOT_RADIUS = 2.5;
const DENSE_POINTS = 16;
const AREA_OPACITY = 0.16;

export type AnswerChartSize = "sm" | "md" | "lg";
const HEIGHT: Record<AnswerChartSize, number> = { sm: 168, md: 232, lg: 288 };

function colorOf(index: number): string {
  return SERIES_COLORS[index % SERIES_COLORS.length] ?? "var(--chart-1)";
}

function typeOf(columns: readonly ResultColumn[], name: string): ColumnType {
  return columns.find((column) => column.name === name)?.type ?? "number";
}

function valuesOf(rows: readonly Row[], series: readonly ChartSeries[]): number[] {
  return rows.flatMap((row) =>
    series.flatMap((one) => {
      const cell = row[one.column];
      return typeof cell === "number" ? [cell] : [];
    }),
  );
}

/** Stacked bars measure their sum per category, not each part. */
function stackedTotals(rows: readonly Row[], series: readonly ChartSeries[]): number[] {
  return rows.map((row) =>
    series.reduce((sum, one) => {
      const cell = row[one.column];
      return sum + (typeof cell === "number" ? cell : 0);
    }, 0),
  );
}

function sideDomain(input: {
  rows: readonly Row[];
  series: readonly ChartSeries[];
  columns: readonly ResultColumn[];
  stacked: boolean;
}): Domain | null {
  const { rows, series, columns, stacked } = input;
  if (series.length === 0) return null;
  const bars = series.some((one) => one.mark !== "line");
  const values = stacked && bars ? stackedTotals(rows, series) : valuesOf(rows, series);
  return axisDomain(values, { bars, type: typeOf(columns, series[0]?.column ?? "") });
}

function SeriesMark({
  series,
  index,
  animate,
  stacked,
  dense,
  label,
  horizontal,
}: {
  series: ChartSeries;
  index: number;
  animate: boolean;
  stacked: boolean;
  dense: boolean;
  label: ((value: number) => string) | null;
  horizontal: boolean;
}): ReactElement {
  const axis = series.axis ?? "left";
  const common = {
    dataKey: series.column,
    name: series.label ?? series.column,
    ...(horizontal ? { xAxisId: axis } : { yAxisId: axis }),
    ...(stacked && series.mark !== "line" ? { stackId: axis } : {}),
    ...drawIn(animate),
  };
  const color = colorOf(index);
  if (series.mark === "bar")
    return (
      <Bar
        {...common}
        fill={color}
        maxBarSize={MAX_BAR}
        radius={horizontal ? [0, BAR_RADIUS, BAR_RADIUS, 0] : [BAR_RADIUS, BAR_RADIUS, 0, 0]}
      >
        {label ? (
          <LabelList
            dataKey={series.column}
            fill="var(--foreground)"
            fontSize={FONT_SIZE}
            formatter={(value: unknown) => (typeof value === "number" ? label(value) : "")}
            position={horizontal ? "right" : "top"}
          />
        ) : null}
      </Bar>
    );
  if (series.mark === "area")
    return (
      <Area
        {...common}
        connectNulls
        fill={color}
        fillOpacity={AREA_OPACITY}
        stroke={color}
        strokeWidth={LINE_WIDTH}
        type="monotone"
      />
    );
  return (
    <Line
      {...common}
      connectNulls
      dot={dense ? false : { fill: color, strokeWidth: 0, ["r"]: DOT_RADIUS }}
      stroke={color}
      strokeWidth={LINE_WIDTH}
      type="monotone"
    />
  );
}

function valueAxis(input: {
  id: "left" | "right";
  domain: Domain;
  type: ColumnType;
  horizontal: boolean;
}): ReactElement {
  const props = {
    axisLine: false,
    domain: [input.domain.min, input.domain.max],
    fontSize: FONT_SIZE,
    stroke: "var(--muted-foreground)",
    tickCount: 5,
    tickFormatter: (value: number) => formatAxis({ value, type: input.type }),
    tickLine: false,
    allowDecimals: input.type !== "number" || input.domain.max - input.domain.min < 5,
  };
  if (input.horizontal)
    return (
      <XAxis
        {...props}
        key={input.id}
        orientation={input.id === "right" ? "top" : "bottom"}
        type="number"
        xAxisId={input.id}
      />
    );
  return (
    <YAxis {...props} key={input.id} orientation={input.id} width={AXIS_WIDTH} yAxisId={input.id} />
  );
}

export function AnswerChart({
  block,
  columns,
  rows: given,
  size = "md",
}: {
  block: ChartBlock;
  columns: readonly ResultColumn[];
  rows: readonly Row[];
  size?: AnswerChartSize | undefined;
}): ReactElement {
  const animate = useChartMotion();
  const series = block.series;
  const bars = series.some((one) => one.mark === "bar");
  const stacked = block.layout === "stacked";
  const rows = orderRows(given, {
    category: block.category,
    measure: series[0]?.column,
    bars,
    series: series.length,
  });
  const categoryType = typeOf(columns, block.category);
  const labels = rows.map((row) => tick(row[block.category] ?? null));
  const shape = chartShape({
    labels,
    bars,
    time: categoryType === "date",
    base: HEIGHT[size],
  });
  const left = series.filter((one) => (one.axis ?? "left") === "left");
  const right = series.filter((one) => one.axis === "right");
  const leftDomain = sideDomain({ rows, series: left, columns, stacked });
  const rightDomain = sideDomain({ rows, series: right, columns, stacked: false });
  const leftType = typeOf(columns, left[0]?.column ?? "");
  const writeValues = (leftDomain?.labelBars ?? false) && series.length === 1 && !stacked;
  const dense = rows.length > DENSE_POINTS;
  const categoryAxis = shape.horizontal ? (
    <YAxis
      axisLine={false}
      dataKey={block.category}
      fontSize={FONT_SIZE}
      interval={0}
      stroke="var(--muted-foreground)"
      tickFormatter={tick}
      tickLine={false}
      type="category"
      width={shape.labelWidth}
    />
  ) : (
    <XAxis
      axisLine={false}
      dataKey={block.category}
      fontSize={FONT_SIZE}
      interval={shape.tickEvery - 1}
      stroke="var(--muted-foreground)"
      tickFormatter={tick}
      tickLine={false}
    />
  );
  return (
    <figure className="grid min-w-0 gap-3">
      <ResponsiveContainer height={shape.height} minWidth={0} width="100%">
        <ComposedChart
          accessibilityLayer
          data={rows}
          layout={shape.horizontal ? "vertical" : "horizontal"}
          margin={{ top: writeValues ? 18 : 6, right: writeValues ? 36 : 6, bottom: 0, left: 0 }}
        >
          <CartesianGrid
            horizontal={!shape.horizontal}
            stroke="var(--chart-grid)"
            vertical={shape.horizontal}
          />
          {categoryAxis}
          {leftDomain
            ? valueAxis({
                id: "left",
                domain: leftDomain,
                type: leftType,
                horizontal: shape.horizontal,
              })
            : null}
          {rightDomain
            ? valueAxis({
                id: "right",
                domain: rightDomain,
                type: typeOf(columns, right[0]?.column ?? ""),
                horizontal: shape.horizontal,
              })
            : null}
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            cursor={{ fill: "var(--muted)", fillOpacity: 0.5 }}
            formatter={(value, name) => {
              const one = series.find(
                (candidate) => (candidate.label ?? candidate.column) === name,
              );
              return typeof value === "number"
                ? formatValue({ value, type: typeOf(columns, one?.column ?? "") })
                : "";
            }}
            labelFormatter={(value) =>
              formatValue({ value: typeof value === "string" ? value : "", type: categoryType })
            }
          />
          {series.map((one, index) => (
            <SeriesMark
              animate={animate}
              dense={dense}
              horizontal={shape.horizontal}
              index={index}
              key={one.column}
              label={writeValues ? (value) => formatValue({ value, type: leftType }) : null}
              series={one}
              stacked={stacked}
            />
          ))}
        </ComposedChart>
      </ResponsiveContainer>
      {series.length > 1 ? (
        <figcaption className="flex flex-wrap gap-x-4 gap-y-1">
          {series.map((one, index) => (
            <ChartLegend color={colorOf(index)} key={one.column} label={one.label ?? one.column} />
          ))}
        </figcaption>
      ) : null}
    </figure>
  );
}
