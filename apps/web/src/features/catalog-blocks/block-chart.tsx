"use client";

import { useState, type ReactElement } from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { ChartLegend, TOOLTIP_STYLE } from "~/features/finance-analytics/chart-shared";

import { drawIn, useChartMotion } from "./use-motion";
import { formatAxis, formatValue, isMonth, tick } from "./format";
import type { ChartBlock, ChartSeries, ResultColumn, Row } from "./spec";

/*
 * The chart block: bar, line and area series over one category, on one or two value axes, grouped
 * or stacked. Colours follow the analytics pages: the first series in the brand chart colour, the
 * second in gold. The first draw and every change of data glide (recharts animates between data
 * sets); under reduced motion the chart appears and changes in one step.
 */

const SERIES_COLORS = [
  "var(--chart-1)",
  "var(--chart-gold)",
  "var(--chart-3)",
  "var(--muted-foreground)",
];
const BAR_RADIUS = 3;
const MAX_BAR = 32;
const AXIS_WIDTH = 48;
const MONEY_WIDTH = 88;
const FONT_SIZE = 12;
const LINE_WIDTH = 2;
const DOT_RADIUS = 3;
const AREA_OPACITY = 0.18;

export type ChartSize = "sm" | "md" | "lg";

const HEIGHT: Record<ChartSize, number> = { sm: 150, md: 220, lg: 300 };

/** A tooltip value, formatted as its series' column says; series are told apart by name. */
function tooltipValue(input: {
  block: ChartBlock;
  columns: readonly ResultColumn[];
  value: number | string | readonly (number | string)[] | undefined;
  name: number | string | undefined;
}): string {
  if (typeof input.value !== "number") return "";
  const series = input.block.series.find(
    (candidate) => (candidate.label ?? candidate.column) === input.name,
  );
  return formatValue({ value: input.value, type: columnType(input.columns, series?.column ?? "") });
}

function columnType(columns: readonly ResultColumn[], name: string): ResultColumn["type"] {
  return columns.find((column) => column.name === name)?.type ?? "number";
}

function colorOf(index: number): string {
  return SERIES_COLORS[index % SERIES_COLORS.length] ?? "var(--chart-1)";
}

function Series({
  series,
  index,
  animate,
  stacked,
  discrete,
}: {
  series: ChartSeries;
  index: number;
  animate: boolean;
  stacked: boolean;
  discrete: boolean;
}): ReactElement {
  const common = {
    dataKey: series.column,
    name: series.label ?? series.column,
    yAxisId: series.axis ?? "left",
    ...(stacked && series.mark !== "line" ? { stackId: series.axis ?? "left" } : {}),
    ...drawIn(animate),
  };
  const color = colorOf(index);
  if (series.mark === "bar")
    return (
      <Bar {...common} fill={color} maxBarSize={MAX_BAR} radius={[BAR_RADIUS, BAR_RADIUS, 0, 0]} />
    );
  if (series.mark === "area")
    return (
      <Area
        {...common}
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
      dot={{ fill: color, strokeWidth: 0, ["r"]: DOT_RADIUS }}
      stroke={color}
      strokeWidth={LINE_WIDTH}
      type={discrete ? "linear" : "monotone"}
      connectNulls={false}
    />
  );
}

function Legend({ series }: { series: readonly ChartSeries[] }): ReactElement {
  return (
    <figcaption className="flex flex-wrap gap-x-4 gap-y-1">
      {series.map((one, index) => (
        <ChartLegend color={colorOf(index)} key={one.column} label={one.label ?? one.column} />
      ))}
    </figcaption>
  );
}

function axisProps(type: ResultColumn["type"]): object {
  return {
    axisLine: false,
    fontSize: FONT_SIZE,
    stroke: "var(--muted-foreground)",
    tickFormatter: (value: number) => (type === "money" ? "R$ " : "") + formatAxis({ value, type }),
    tickLine: false,
    width: type === "money" ? MONEY_WIDTH : AXIS_WIDTH,
  };
}

const PERIOD_STEP = 46;
const END_PADDING = PERIOD_STEP / 2;

/** Round evenly spaced positions to real periods, retaining both endpoints. */
export function periodTicks(labels: readonly string[], width: number): string[] {
  const last = labels.length - 1;
  if (last <= 1 || last * PERIOD_STEP <= width) return [...labels];
  // Rounding to real periods can otherwise place adjacent labels too close.
  const stride = Math.ceil((last * PERIOD_STEP) / Math.max(width, 1));
  const intervals = Math.max(1, Math.floor(last / stride));
  return Array.from(
    { length: intervals + 1 },
    (_unused, index) => labels[Math.round((index * last) / intervals)]!,
  );
}

function periodAxis(input: {
  discrete: boolean;
  width: number;
  type: ResultColumn["type"];
  rows: readonly Row[];
  category: string;
}): object {
  if (!input.discrete) return { interval: "preserveStartEnd" };
  const axisWidth = input.type === "money" ? MONEY_WIDTH : AXIS_WIDTH;
  return {
    interval: 0,
    padding: { left: END_PADDING, right: END_PADDING },
    ticks: periodTicks(
      input.rows.map((row) => String(row[input.category])),
      input.width - axisWidth - PERIOD_STEP,
    ),
  };
}

function BlockTooltip({
  block,
  columns,
}: {
  block: ChartBlock;
  columns: readonly ResultColumn[];
}): ReactElement {
  return (
    <Tooltip
      contentStyle={TOOLTIP_STYLE}
      cursor={{ fill: "var(--muted)", fillOpacity: 0.5 }}
      formatter={(value, name) => tooltipValue({ block, columns, value, name })}
      labelFormatter={(value) =>
        formatValue({
          value: typeof value === "string" ? value : "",
          type: columnType(columns, block.category),
        })
      }
    />
  );
}

export function BlockChart({
  block,
  columns,
  rows,
  size = "md",
  domain,
  discrete = rows.every((row) => isMonth(row[block.category] ?? null)),
}: {
  block: ChartBlock;
  columns: readonly ResultColumn[];
  rows: readonly Row[];
  domain?: [number, number];
  discrete?: boolean;
  size?: ChartSize | undefined;
}): ReactElement {
  const animate = useChartMotion();
  const [width, setWidth] = useState(0);
  const left = block.series.find((series) => (series.axis ?? "left") === "left");
  const right = block.series.find((series) => series.axis === "right");
  const leftType = columnType(columns, left?.column ?? "");
  return (
    <figure className="grid min-w-0 gap-3">
      <ResponsiveContainer
        {...(discrete ? { onResize: setWidth } : {})}
        height={HEIGHT[size]}
        minWidth={0}
        width="100%"
      >
        <ComposedChart
          accessibilityLayer
          data={[...rows]}
          margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
        >
          <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
          <XAxis
            axisLine={false}
            dataKey={block.category}
            fontSize={FONT_SIZE}
            {...periodAxis({ discrete, width, type: leftType, rows, category: block.category })}
            stroke="var(--muted-foreground)"
            tickFormatter={tick}
            tickLine={false}
          />
          <YAxis
            domain={domain ?? (left?.mark === "bar" ? [0, "auto"] : ["auto", "auto"])}
            yAxisId="left"
            {...axisProps(leftType)}
          />
          {right ? (
            <YAxis
              orientation="right"
              yAxisId="right"
              {...axisProps(columnType(columns, right.column))}
            />
          ) : null}
          <BlockTooltip block={block} columns={columns} />
          {block.series.map((series, index) => (
            <Series
              animate={animate}
              discrete={discrete}
              index={index}
              key={series.column}
              series={series}
              stacked={block.layout === "stacked"}
            />
          ))}
        </ComposedChart>
      </ResponsiveContainer>
      <Legend series={block.series} />
    </figure>
  );
}
