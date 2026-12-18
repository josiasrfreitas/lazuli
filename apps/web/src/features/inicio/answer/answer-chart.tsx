"use client";

import { useState, type ComponentProps, type ReactElement } from "react";
import {
  CartesianGrid,
  ComposedChart,
  ReferenceLine,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";

import { ChartLegend } from "../../finance-analytics/chart-shared";

import { formatAxis, formatValue, tick } from "../../catalog-blocks/format";
import type {
  ChartBlock,
  ChartSeries,
  ColumnType,
  ResultColumn,
  Row,
} from "../../catalog-blocks/spec";
import { useChartMotion } from "../../catalog-blocks/use-motion";
import styles from "./answer.module.css";
import { FONT_SIZE, lonePoints, SeriesMark, type MarkOptions, type Write } from "./chart-marks";
import { lookTooltip, plainTooltip, spoken, typeOf, valuesOf, type Words } from "./chart-note";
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
const AXIS_WIDTH = 52;
const DENSE_POINTS = 16;
/** Room for values written on bars: above a vertical chart, beside a horizontal one. */
const WRITTEN_TOP = 18;
const WRITTEN_RIGHT = 36;
const EDGE = 6;
/** A plain number axis spanning fewer units than this keeps whole ticks. */
const FEW_UNITS = 5;
const WHOLE = 100;
const AXIS_PARTS = 4;
const QUARTERS = Array.from({ length: AXIS_PARTS + 1 }, (_tick, index) => index / AXIS_PARTS);
const FULL: Domain = { min: 0, max: 1, labelBars: false };
/** What a category's name needs to be read, side by side. */
const NAME_WIDTH = 52;
/** A written figure beside a lying bar: "R$ 12.345,00 · 12%" at the most. */
const FIGURE_WIDTH = 7;
const MAX_FIGURE = 132;

export type AnswerChartSize = "sm" | "md" | "lg";
const HEIGHT: Record<AnswerChartSize, number> = { sm: 168, md: 232, lg: 288 };

/**
 * How a chart someone asked for is drawn, by a chart that comes with its rows in order. Without a
 * look the chart keeps the Início's own rules.
 */
export type ChartLook = {
  colors: readonly string[];
  /** Whether the bars lie down; left out, the labels decide. */
  lying?: boolean | undefined;
  /** The color of a mark, when the points differ: a palette by value, or a highlight. */
  colorAt?: ((series: number, row: Row) => string) | undefined;
  /** The points a line underlines. */
  strong?: ((row: Row) => boolean) | undefined;
  write?: Write | undefined;
  /** A value across the plot, in the measure's unit; the caption of the chart names it. */
  reference?: number | null | undefined;
  /** Every category fills the whole height, each part a share of it. */
  shares?: ((value: number, whole: number) => string) | undefined;
  legend?: boolean | undefined;
  /** A line over the bars, through the same values. */
  traced?: boolean | undefined;
};

function colorOf(index: number, colors: readonly string[] = SERIES_COLORS): string {
  return colors[index % colors.length] ?? "var(--chart-1)";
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
  reference?: number | null | undefined;
}): Domain | null {
  const { rows, series, columns, stacked, reference } = input;
  if (series.length === 0) return null;
  const bars = series.some((one) => one.mark !== "line");
  const values = stacked && bars ? stackedTotals(rows, series) : valuesOf(rows, series);
  const also = typeof reference === "number" ? [reference] : [];
  return axisDomain([...values, ...also], { bars, type: typeOf(columns, series[0]?.column ?? "") });
}

function valueAxis(input: {
  id: "left" | "right";
  domain: Domain;
  type: ColumnType;
  horizontal: boolean;
  even: boolean;
  shares: boolean;
}): ReactElement {
  const own = input.even ? axisTicks(input.domain) : undefined;
  const ticks = input.shares ? QUARTERS : own;
  const props = {
    ...(ticks ? { ticks } : {}),
    axisLine: false,
    domain: [input.domain.min, input.domain.max],
    fontSize: FONT_SIZE,
    stroke: "var(--muted-foreground)",
    tickCount: 5,
    tickFormatter: (value: number) =>
      input.shares
        ? formatAxis({ value: value * WHOLE, type: "percent" })
        : formatAxis({ value, type: input.type }),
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

type Request = {
  columns: readonly ResultColumn[];
  rows: readonly Row[];
  size: AnswerChartSize;
  look: ChartLook | undefined;
};

/** Whoever chose a look chose the order too. */
function orderedRows({ series, category }: ChartBlock, { rows, look }: Request): Row[] {
  if (look) return [...rows];
  const bars = series.some((one) => one.mark === "bar");
  return orderRows(rows, { category, measure: series[0]?.column, bars, series: series.length });
}

/** Room for each bar of a category; the parts of a pile share one. */
function shapeFor(
  { series, layout, category }: ChartBlock,
  { rows, columns, size, look }: Request,
): ChartShape {
  return chartShape({
    labels: rows.map((row) => tick(row[category] ?? null)),
    bars: series.some((one) => one.mark === "bar"),
    time: typeOf(columns, category) === "date",
    base: HEIGHT[size],
    series: look && layout === "stacked" ? 1 : series.length,
    lines: series.some((one) => one.mark !== "bar"),
    lying: look?.lying,
  });
}

function sideOf(
  side: "left" | "right",
  { block, rows, columns, look }: Omit<Request, "size"> & { block: ChartBlock },
): ChartModel["left"] {
  const series = block.series.filter((one) => (one.axis ?? "left") === side);
  const type = typeOf(columns, series[0]?.column ?? "");
  if (look?.shares) return { domain: series.length > 0 ? FULL : null, type };
  const stacked = side === "left" && block.layout === "stacked";
  const reference = side === "left" ? look?.reference : null;
  return { domain: sideDomain({ rows, series, columns, stacked, reference }), type };
}

function chartModel(block: ChartBlock, request: Request): ChartModel {
  const { columns, look } = request;
  const rows = orderedRows(block, request);
  const sides = { block, rows, columns, look };
  const left = sideOf("left", sides);
  const stacked = block.layout === "stacked";
  const single = block.series.length === 1 && !stacked && !look?.write;
  return {
    rows,
    shape: shapeFor(block, { ...request, rows }),
    categoryType: typeOf(columns, block.category),
    left,
    right: sideOf("right", sides),
    stacked,
    writeValues: single && left.domain !== null && left.domain.labelBars,
    dense: rows.length > DENSE_POINTS,
  };
}

function sideAxis(
  id: "left" | "right",
  {
    side,
    ...axis
  }: { side: ChartModel["left"]; horizontal: boolean; even: boolean; shares: boolean },
): ReactElement | null {
  return side.domain ? valueAxis({ id, domain: side.domain, type: side.type, ...axis }) : null;
}

function ChartCaption({
  series,
  look,
}: {
  series: readonly ChartSeries[];
  look: ChartLook | undefined;
}): ReactElement | null {
  const { colors, legend = true } = look ?? {};
  if (series.length <= 1 || !legend) return null;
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

type Margin = { top: number; right: number; bottom: number; left: number };

/** Room for the figures written outside the bars. */
function marginOf(
  { rows, shape, writeValues, stacked }: ChartModel,
  { series, write }: { series: readonly ChartSeries[]; write: Write | undefined },
): Margin {
  const margin = { top: EDGE, right: EDGE, bottom: 0, left: 0 };
  if (writeValues) return { ...margin, top: WRITTEN_TOP, right: WRITTEN_RIGHT };
  if (!write || stacked) return margin;
  if (!shape.horizontal) return { ...margin, top: WRITTEN_TOP };
  const lengths = rows.flatMap((row) => series.map(({ column }) => write(row, column).length));
  const right = Math.min(Math.max(...lengths, 0) * FIGURE_WIDTH + EDGE * 2, MAX_FIGURE);
  return { ...margin, right };
}

/** The mean or the median, dashed across the plot. */
function referenceLine(value: number | null | undefined, horizontal: boolean): ReactElement | null {
  if (typeof value !== "number") return null;
  const place = horizontal ? { ["x"]: value, xAxisId: "left" } : { ["y"]: value, yAxisId: "left" };
  return (
    <ReferenceLine
      {...place}
      className={styles.reference ?? ""}
      stroke="var(--foreground)"
      strokeDasharray="5 4"
      zIndex={ABOVE_MARKS}
    />
  );
}

const ABOVE_MARKS = 500;

/** Every name the width of the chart can hold; with more, one in every few. */
function fitted(shape: ChartShape, { width, count }: { width: number; count: number }): ChartShape {
  if (shape.horizontal || width === 0) return shape;
  return {
    ...shape,
    tickEvery: Math.max(1, Math.ceil((count * NAME_WIDTH) / (width - AXIS_WIDTH))),
  };
}

type Drawing = {
  model: ChartModel;
  block: ChartBlock;
  look: ChartLook | undefined;
  format: typeof formatValue;
  animate: boolean;
};

function markOptions(index: number, { model, block, look, format, animate }: Drawing): MarkOptions {
  const { rows, shape, stacked, dense, writeValues, left } = model;
  const { series } = block;
  const { colorAt, strong, write } = look ?? {};
  return {
    animate,
    rows,
    stacked,
    dense,
    horizontal: shape.horizontal,
    lone: look ? lonePoints(rows, series[index]?.column ?? "") : null,
    label: writeValues ? (value) => format({ value, type: left.type }) : null,
    colorAt: colorAt && ((row) => colorAt(index, row)),
    strong,
    write,
    seat: {
      index,
      count: series.filter(({ mark }) => mark === "bar").length,
      // The line that retraces the bars takes the room over them, as another measure would.
      series: series.length + (look?.traced ? 1 : 0),
    },
  };
}

/** The plot of a look takes its height from the width of the answer; lying bars, from their number. */
function Frame({
  model,
  look,
  onWidth,
  children,
}: {
  model: ChartModel;
  look: ChartLook | undefined;
  onWidth: (width: number) => void;
  children: ReactElement;
}): ReactElement {
  const { horizontal, height } = model.shape;
  const sized = look !== undefined && !horizontal;
  return (
    <div className={sized ? styles.plot : undefined}>
      <ResponsiveContainer
        height={sized ? "100%" : height}
        minWidth={0}
        onResize={onWidth}
        width="100%"
      >
        {children}
      </ResponsiveContainer>
    </div>
  );
}

function wordsOf(
  { model, block, look, format }: Omit<Drawing, "animate">,
  columns: readonly ResultColumn[],
): Words {
  const { colors, colorAt, shares } = look ?? {};
  return {
    block,
    columns,
    format,
    categoryType: model.categoryType,
    colorAt: (index, row) => colorAt?.(index, row) ?? colorOf(index, colors),
    share: shares,
  };
}

/** How recharts lays the plot out: its direction, its piles and the room around it. */
function layoutOf({
  model,
  block,
  look,
}: Drawing): Pick<
  ComponentProps<typeof ComposedChart>,
  "data" | "layout" | "margin" | "stackOffset"
> {
  const { write, shares } = look ?? {};
  return {
    data: model.rows,
    layout: model.shape.horizontal ? "vertical" : "horizontal",
    margin: marginOf(model, { series: block.series, write }),
    stackOffset: shares ? "expand" : "sign",
  };
}

/** Dark enough to be told from the bars it crosses, and of their hue: it is the same measure. */
const TRACE_COLOR = "color-mix(in oklab, var(--chart-1) 45%, var(--foreground))";

/** The figures are the bars' own, so the line writes none. */
function tracedLine(drawing: Drawing): ReactElement | null {
  const [bars] = drawing.block.series;
  if (!bars) return null;
  return (
    <SeriesMark
      color={TRACE_COLOR}
      options={{ ...markOptions(0, drawing), colorAt: undefined, write: undefined }}
      series={{ ...bars, mark: "line" }}
    />
  );
}

/** Every mark of the chart, over its grid and axes. */
function plotOf(
  drawing: Drawing,
  { width, fitNames }: { width: number; fitNames: boolean },
): ReactElement {
  const { model, block, look } = drawing;
  const { shape } = model;
  const { horizontal } = shape;
  const named = look ? fitted(shape, { width, count: model.rows.length }) : shape;
  const { colors, shares, reference } = look ?? {};
  const axis = { horizontal, even: look !== undefined };
  return (
    <>
      <CartesianGrid horizontal={!horizontal} stroke="var(--chart-grid)" vertical={horizontal} />
      {categoryAxis(named, { category: block.category, fitNames })}
      {sideAxis("left", { ...axis, side: model.left, shares: shares !== undefined })}
      {sideAxis("right", { ...axis, side: model.right, shares: false })}
      {block.series.map((one, index) => (
        <SeriesMark
          color={colorOf(index, colors)}
          key={one.column}
          options={markOptions(index, drawing)}
          series={one}
        />
      ))}
      {look?.traced ? tracedLine(drawing) : null}
      {referenceLine(reference, horizontal)}
    </>
  );
}

export function AnswerChart({
  block,
  columns,
  rows,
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
  const [width, setWidth] = useState(0);
  const model = chartModel(block, { columns, rows, size, look });
  const drawing = { model, block, look, format, animate };
  const words = wordsOf(drawing, columns);
  return (
    <figure className={look ? styles.figure : "grid min-w-0 gap-3"}>
      <Frame look={look} model={model} onWidth={setWidth}>
        <ComposedChart accessibilityLayer {...layoutOf(drawing)}>
          {plotOf(drawing, { width, fitNames })}
          {look ? lookTooltip(words) : plainTooltip(words)}
          <ChartVoice region={region} say={(row) => spoken(row, words)} />
        </ComposedChart>
      </Frame>
      <VoiceRegion ref={setRegion} shown={look !== undefined} />
      <ChartCaption look={look} series={block.series} />
    </figure>
  );
}
