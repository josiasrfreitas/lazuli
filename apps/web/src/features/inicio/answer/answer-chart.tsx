"use client";

import { useState, type Key, type ReactElement } from "react";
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

import { ChartLegend, TOOLTIP_STYLE } from "../../finance-analytics/chart-shared";

import copyPt from "../../../i18n/pt";
import { formatAxis, formatValue, tick } from "../../catalog-blocks/format";
import type {
  ChartBlock,
  ChartSeries,
  ColumnType,
  ResultColumn,
  Row,
} from "../../catalog-blocks/spec";
import { ChartReading, type ReadingRow } from "../../analytics/blocks/charts/chart-reading";
import { drawIn, useChartMotion } from "../../catalog-blocks/use-motion";
import styles from "./answer.module.css";
import { ChartVoice } from "./chart-voice";
import {
  axisDomain,
  axisTicks,
  chartShape,
  orderRows,
  type ChartShape,
  type Domain,
} from "./chart-rules";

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
/** Room for values written on bars: above a vertical chart, beside a horizontal one. */
const WRITTEN_TOP = 18;
const WRITTEN_RIGHT = 36;
const EDGE = 6;
/** A plain number axis spanning fewer units than this keeps whole ticks. */
const FEW_UNITS = 5;
const CURSOR_OPACITY = 0.5;
/** Parts of one bar: square, with the card showing between them. */
const STACKED_PART = { radius: 0, stroke: "var(--card)", strokeWidth: 1.5 };

export type AnswerChartSize = "sm" | "md" | "lg";
const HEIGHT: Record<AnswerChartSize, number> = { sm: 168, md: 232, lg: 288 };

/** A form someone asked for: its colors, and whether its bars lie down. */
export type ChartLook = {
  colors: readonly string[];
  /** Left out, the labels decide. */
  lying?: boolean | undefined;
};

function colorOf(index: number, colors: readonly string[] = SERIES_COLORS): string {
  return colors[index % colors.length] ?? "var(--chart-1)";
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

/** Stacked bars measure their sum per category, not each part; what is negative piles downwards. */
function stackedTotals(rows: readonly Row[], series: readonly ChartSeries[]): number[] {
  return rows.flatMap((row) => {
    let above = 0;
    let below = 0;
    for (const value of valuesOf([row], series)) {
      if (value < 0) below += value;
      else above += value;
    }
    return below < 0 ? [above, below] : [above];
  });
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

type MarkOptions = {
  animate: boolean;
  stacked: boolean;
  dense: boolean;
  label: ((value: number) => string) | null;
  horizontal: boolean;
  /** Points with a hole on both sides, which a broken line would not show; null joins the holes. */
  lone: ReadonlySet<number> | null;
};

type CommonProps = {
  dataKey: string;
  name: string;
  xAxisId?: string;
  yAxisId?: string;
  stackId?: string;
} & ReturnType<typeof drawIn>;

function commonProps(
  series: ChartSeries,
  { horizontal, stacked, animate }: Pick<MarkOptions, "horizontal" | "stacked" | "animate">,
): CommonProps {
  const axis = series.axis ?? "left";
  return {
    dataKey: series.column,
    name: series.label ?? series.column,
    ...(horizontal ? { xAxisId: axis } : { yAxisId: axis }),
    ...(stacked && series.mark !== "line" ? { stackId: axis } : {}),
    ...drawIn(animate),
  };
}

function barMark(
  series: ChartSeries,
  {
    common,
    color,
    label,
    horizontal,
    stacked,
  }: Pick<MarkOptions, "label" | "horizontal" | "stacked"> & {
    common: CommonProps;
    color: string;
  },
): ReactElement {
  return (
    <Bar
      {...common}
      fill={color}
      maxBarSize={MAX_BAR}
      radius={horizontal ? [0, BAR_RADIUS, BAR_RADIUS, 0] : [BAR_RADIUS, BAR_RADIUS, 0, 0]}
      {...(stacked ? STACKED_PART : {})}
    >
      {label ? (
        <LabelList
          dataKey={series.column}
          fill="var(--foreground)"
          fontSize={FONT_SIZE}
          formatter={(value) => (typeof value === "number" ? label(value) : "")}
          position={horizontal ? "right" : "top"}
        />
      ) : null}
    </Bar>
  );
}

/** Where a value stands between two missing ones. */
function lonePoints(rows: readonly Row[], column: string): ReadonlySet<number> {
  const given = (index: number): boolean => typeof rows[index]?.[column] === "number";
  return new Set(
    rows.flatMap((_row, index) =>
      given(index) && !given(index - 1) && !given(index + 1) ? [index] : [],
    ),
  );
}

type Dot = {
  key?: Key | null | undefined;
  index?: number | undefined;
  cx?: number | undefined;
  cy?: number | undefined;
};

function loneDot(lone: ReadonlySet<number>, color: string): (dot: Dot) => ReactElement {
  return function dot({ key, index = -1, cx, cy }) {
    return lone.has(index) ? (
      <circle cx={cx} cy={cy} fill={color} key={key} r={DOT_RADIUS} />
    ) : (
      <g key={key} />
    );
  };
}

function SeriesMark({
  series,
  color,
  animate,
  stacked,
  dense,
  label,
  horizontal,
  lone,
}: MarkOptions & { series: ChartSeries; color: string }): ReactElement {
  const common = commonProps(series, { horizontal, stacked, animate });
  if (series.mark === "bar") return barMark(series, { common, color, label, horizontal, stacked });
  const alone = lone && lone.size > 0 ? loneDot(lone, color) : false;
  if (series.mark === "area")
    return (
      <Area
        {...common}
        connectNulls={lone === null}
        dot={alone}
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
      connectNulls={lone === null}
      dot={dense ? alone : { fill: color, strokeWidth: 0, ["r"]: DOT_RADIUS }}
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
  even: boolean;
}): ReactElement {
  const ticks = input.even ? axisTicks(input.domain) : undefined;
  const props = {
    ...(ticks ? { ticks } : {}),
    axisLine: false,
    domain: [input.domain.min, input.domain.max],
    fontSize: FONT_SIZE,
    stroke: "var(--muted-foreground)",
    tickCount: 5,
    tickFormatter: (value: number) => formatAxis({ value, type: input.type }),
    tickLine: false,
    allowDecimals: input.type !== "number" || input.domain.max - input.domain.min < FEW_UNITS,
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

function categoryAxis(
  shape: ChartShape,
  { category, fitNames }: { category: string; fitNames: boolean },
): ReactElement {
  if (shape.horizontal)
    return (
      <YAxis
        axisLine={false}
        dataKey={category}
        fontSize={FONT_SIZE}
        interval={0}
        stroke="var(--muted-foreground)"
        tickFormatter={tick}
        tickLine={false}
        type="category"
        width={shape.labelWidth}
      />
    );
  return (
    <XAxis
      axisLine={false}
      dataKey={category}
      fontSize={FONT_SIZE}
      height={WRAPPED_AXIS_HEIGHT}
      interval={fitNames ? "equidistantPreserveStart" : shape.tickEvery - 1}
      padding={fitNames ? NAME_ROOM : NO_ROOM}
      stroke="var(--muted-foreground)"
      tick={<WrappedTick />}
      tickLine={false}
      {...(fitNames ? { tickFormatter: tick } : {})}
    />
  );
}

const WRAPPED_AXIS_HEIGHT = 34;
/** Half a month name: the first and last points of a line sit on the edges without it. */
const NAME_ROOM = { left: 24, right: 24 };
const NO_ROOM = { left: 0, right: 0 };
const TICK_GAP = 4;
const TICK_TOP = 4;
const MIN_TICK_WIDTH = 32;

type TickProps = {
  x?: number;
  y?: number;
  /** The axis width and how many ticks share it, which recharts passes to a custom tick. */
  width?: number;
  visibleTicksCount?: number;
  payload?: { value?: string | number };
};

/**
 * A category label as one HTML text that wraps inside its own band (up to two lines), so "18 anos ou
 * mais" never runs into its neighbour and the English catalog still matches the whole label (a label
 * split into SVG lines would be two texts, and neither would be translated).
 */
export function WrappedTick(props: TickProps): ReactElement {
  const band = (props.width ?? 0) / Math.max(1, props.visibleTicksCount ?? 1);
  const width = Math.max(MIN_TICK_WIDTH, band - TICK_GAP);
  return (
    <foreignObject
      height={WRAPPED_AXIS_HEIGHT}
      width={width}
      x={(props.x ?? 0) - width / 2}
      y={(props.y ?? 0) - TICK_TOP}
    >
      <div className={styles.tick}>{tick(props.payload?.value ?? "")}</div>
    </foreignObject>
  );
}

type ChartModel = {
  rows: Row[];
  shape: ChartShape;
  categoryType: ColumnType;
  left: { domain: Domain | null; type: ColumnType };
  right: { domain: Domain | null; type: ColumnType };
  stacked: boolean;
  writeValues: boolean;
  dense: boolean;
};

function chartModel(
  block: ChartBlock,
  {
    columns,
    rows: given,
    size,
    lying,
  }: {
    columns: readonly ResultColumn[];
    rows: readonly Row[];
    size: AnswerChartSize;
    lying: boolean | undefined;
  },
): ChartModel {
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
  const shape = chartShape({
    labels: rows.map((row) => tick(row[block.category] ?? null)),
    bars,
    time: categoryType === "date",
    base: HEIGHT[size],
    series: series.length,
    lines: series.some((one) => one.mark !== "bar"),
    lying,
  });
  const left = series.filter((one) => (one.axis ?? "left") === "left");
  const right = series.filter((one) => one.axis === "right");
  const leftDomain = sideDomain({ rows, series: left, columns, stacked });
  return {
    rows,
    shape,
    categoryType,
    left: { domain: leftDomain, type: typeOf(columns, left[0]?.column ?? "") },
    right: {
      domain: sideDomain({ rows, series: right, columns, stacked: false }),
      type: typeOf(columns, right[0]?.column ?? ""),
    },
    stacked,
    writeValues: (leftDomain?.labelBars ?? false) && series.length === 1 && !stacked,
    dense: rows.length > DENSE_POINTS,
  };
}

function sideAxis(
  id: "left" | "right",
  { side, horizontal, even }: { side: ChartModel["left"]; horizontal: boolean; even: boolean },
): ReactElement | null {
  return side.domain
    ? valueAxis({ id, domain: side.domain, type: side.type, horizontal, even })
    : null;
}

function ChartCaption({
  series,
  colors,
}: {
  series: readonly ChartSeries[];
  colors: readonly string[] | undefined;
}): ReactElement | null {
  if (series.length <= 1) return null;
  return (
    <figcaption className="flex flex-wrap gap-x-4 gap-y-1">
      {series.map((one, index) => (
        <ChartLegend
          color={colorOf(index, colors)}
          key={one.column}
          label={one.label ?? one.column}
        />
      ))}
    </figcaption>
  );
}

/** A rule through a line's point; over a bar it would only cut the bar in two. */
function cursorOf(series: readonly ChartSeries[]): false | { stroke: string } {
  return series.some((one) => one.mark !== "bar") && { stroke: "var(--border-strong)" };
}

/** What turns a row into words. */
type Words = {
  block: ChartBlock;
  columns: readonly ResultColumn[];
  format: typeof formatValue;
  categoryType: ColumnType;
  colors?: readonly string[] | undefined;
};

/** Every series of one category, and their sum when they are parts of one bar. */
function readingRows(row: Row, { block, columns, format, colors }: Words): ReadingRow[] {
  const { series, layout } = block;
  const type = typeOf(columns, series[0]?.column ?? "");
  const rows = series.map((one, index) => ({
    label: one.label ?? one.column,
    value:
      typeof row[one.column] === "number"
        ? format({ value: row[one.column] ?? null, type })
        : copyPt.noRecord,
    color: series.length > 1 ? colorOf(index, colors) : undefined,
  }));
  if (layout !== "stacked" || type === "percent") return rows;
  const values = valuesOf([row], series);
  if (values.length === 0) return rows;
  const sum = values.reduce((total, value) => total + value, 0);
  return [...rows, { label: copyPt.total, value: format({ value: sum, type }) }];
}

function pointName(row: Row, { block, categoryType }: Words): string {
  return formatValue({ value: row[block.category] ?? null, type: categoryType });
}

/** The note of a point as one sentence, for who hears the chart. */
function spoken(row: Row, words: Words): string {
  const values = readingRows(row, words).map(({ label, value }) => `${label}: ${value}`);
  return [pointName(row, words), ...values].join(", ");
}

/** The note of a chart someone asked for: text in the text's color, a dot for each series. */
function lookTooltip(words: Words): ReactElement {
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

function plainTooltip({ block, columns, format, categoryType }: Words): ReactElement {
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

/** Where the points are said; a chart without a look keeps the voice of its own note. */
function VoiceRegion({
  ref,
  shown,
}: {
  ref: (element: HTMLElement | null) => void;
  shown: boolean;
}): ReactElement | null {
  return shown ? <span aria-live="polite" className="sr-only" ref={ref} role="status" /> : null;
}

/** Room for values written on the bars. */
function marginOf(written: boolean): { top: number; right: number; bottom: number; left: number } {
  return {
    top: written ? WRITTEN_TOP : EDGE,
    right: written ? WRITTEN_RIGHT : EDGE,
    bottom: 0,
    left: 0,
  };
}

export function AnswerChart({
  block,
  columns,
  rows: given,
  size = "md",
  format = formatValue,
  fitNames = false,
  look,
}: {
  block: ChartBlock;
  columns: readonly ResultColumn[];
  rows: readonly Row[];
  size?: AnswerChartSize | undefined;
  /** How a value reads in the tooltip and on a bar; whole reais by default. */
  format?: typeof formatValue;
  /** For a line: room for its first and last names, and only as many names as the width holds. */
  fitNames?: boolean;
  look?: ChartLook | undefined;
}): ReactElement {
  const animate = useChartMotion();
  const [region, setRegion] = useState<HTMLElement | null>(null);
  const series = block.series;
  const model = chartModel(block, { columns, rows: given, size, lying: look?.lying });
  const { rows, shape, categoryType, writeValues } = model;
  const words: Words = { block, columns, format, categoryType, colors: look?.colors };
  const axis = { horizontal: shape.horizontal, even: look !== undefined };
  return (
    <figure className="grid min-w-0 gap-3">
      <ResponsiveContainer height={shape.height} minWidth={0} width="100%">
        <ComposedChart
          accessibilityLayer
          data={rows}
          layout={shape.horizontal ? "vertical" : "horizontal"}
          stackOffset="sign"
          margin={marginOf(writeValues)}
        >
          <CartesianGrid
            horizontal={!shape.horizontal}
            stroke="var(--chart-grid)"
            vertical={shape.horizontal}
          />
          {categoryAxis(shape, { category: block.category, fitNames })}
          {sideAxis("left", { ...axis, side: model.left })}
          {sideAxis("right", { ...axis, side: model.right })}
          {look ? lookTooltip(words) : plainTooltip(words)}
          <ChartVoice region={region} say={(row) => spoken(row, words)} />
          {series.map((one, index) => (
            <SeriesMark
              animate={animate}
              dense={model.dense}
              horizontal={shape.horizontal}
              color={colorOf(index, look?.colors)}
              key={one.column}
              lone={look ? lonePoints(rows, one.column) : null}
              label={writeValues ? (value) => format({ value, type: model.left.type }) : null}
              series={one}
              stacked={model.stacked}
            />
          ))}
        </ComposedChart>
      </ResponsiveContainer>
      <VoiceRegion ref={setRegion} shown={look !== undefined} />
      <ChartCaption colors={look?.colors} series={series} />
    </figure>
  );
}
