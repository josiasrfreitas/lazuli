"use client";

import type { Key, ReactElement } from "react";
import { Area, Bar, Cell, LabelList, Line, usePlotArea } from "recharts";

import type { ChartSeries, Row } from "../../catalog-blocks/spec";
import { drawIn } from "../../catalog-blocks/use-motion";
import styles from "./answer.module.css";

/* The marks of an answer's chart: bars, lines and areas, and the figures written on them. */

const BAR_RADIUS = 3;
const MAX_BAR = 28;
/** A bar with its figure over it. */
const MAX_WRITTEN_BAR = 64;
export const FONT_SIZE = 12;
const LINE_WIDTH = 2;
const DOT_RADIUS = 2.5;
const STRONG_RADIUS = 5;
const AREA_OPACITY = 0.16;
/** Parts of one bar: square, with the card showing between them. */
const STACKED_PART = { radius: 0, stroke: "var(--card)", strokeWidth: 1.5 };
/** What a written figure takes: the width of a character, and the room around a line of them. */
const CHARACTER = 6.8;
const LINE_HEIGHT = 16;
const OFFSET = 6;
const HALF = 0.5;

/** Writes the figure of one mark; empty when it has none. */
export type Write = (row: Row, column: string) => string;

export type MarkOptions = {
  animate: boolean;
  stacked: boolean;
  dense: boolean;
  label: ((value: number) => string) | null;
  horizontal: boolean;
  /** Points with a hole on both sides, which a broken line would not show; null joins the holes. */
  lone: ReadonlySet<number> | null;
  rows: readonly Row[];
  /** The color of each bar, when the bars differ; a bar out of the highlight steps back. */
  colorAt?: ((row: Row) => string) | undefined;
  /** The points a line underlines. */
  strong?: ((row: Row) => boolean) | undefined;
  write?: Write | undefined;
  /** Which series this is, how many of them are bars, and how many there are. */
  seat: { index: number; count: number; series: number };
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

/** Where a value stands between two missing ones. */
export function lonePoints(rows: readonly Row[], column: string): ReadonlySet<number> {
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

/** A dot where `sizeAt` gives it a size. */
function dotWhere(sizeAt: (index: number) => number, color: string): (dot: Dot) => ReactElement {
  return function dot({ key, index = -1, cx, cy }) {
    const size = typeof cy === "number" ? sizeAt(index) : 0;
    return size > 0 ? (
      <circle
        cx={cx}
        cy={cy}
        fill={color}
        key={key}
        r={size}
        stroke="var(--card)"
        strokeWidth={size > DOT_RADIUS ? LINE_WIDTH : 0}
      />
    ) : (
      <g key={key} />
    );
  };
}

type Place = {
  left: number;
  top: number;
  width: number;
  height: number;
};

type FigureOptions = Pick<MarkOptions, "rows" | "horizontal" | "seat"> & {
  column: string;
  write: Write;
  /** Over the mark itself, which then has to hold it. */
  inside: "middle" | "top" | null;
  line: boolean;
};

function textWidth(text: string): number {
  return text.length * CHARACTER;
}

type Text = { left: number; top: number; anchor: "start" | "middle" | "end" };

function insideText(
  text: string,
  { place, at }: { place: Place; at: "middle" | "top" },
): Text | null {
  const { left, top, width, height } = place;
  const fits = Math.abs(width) >= textWidth(text) && Math.abs(height) >= LINE_HEIGHT;
  if (!fits) return null;
  const middle = { left: left + width / 2, anchor: "middle" as const };
  return { ...middle, top: at === "top" ? top + LINE_HEIGHT * HALF + OFFSET : top + height / 2 };
}

function besideText({ left, top, width, height }: Place): Text {
  const back = width < 0;
  return {
    left: left + width + (back ? -OFFSET : OFFSET),
    top: top + height / 2,
    anchor: back ? "end" : "start",
  };
}

/** Whether a line bends upwards at a point, so that its figure is clear of it underneath. */
function dips(index: number, { rows, column }: Pick<FigureOptions, "rows" | "column">): boolean {
  const at = (position: number): number | null => {
    const value = rows[position]?.[column];
    return typeof value === "number" ? value : null;
  };
  const here = at(index) ?? 0;
  return ((at(index - 1) ?? here) + (at(index + 1) ?? here)) / 2 > here;
}

/**
 * Over a bar or beside a line's point. Where the categories are narrower than the figures, one in
 * every few is written, evenly; the note has the others.
 */
function overText(
  index: number,
  { place, plot, options }: { place: Place; plot: number; options: FigureOptions },
): Text | null {
  const { rows, seat, line, write, column } = options;
  const longest = Math.max(...rows.map((row) => textWidth(write(row, column))));
  const room = plot / rows.length / (line ? 1 : seat.count);
  if (index % Math.ceil((longest + OFFSET) / room) !== 0) return null;
  const alone = seat.series === 1;
  const under = line && seat.count === 0 && (alone ? dips(index, options) : seat.index % 2 === 1);
  const edge = Math.min(place.top, place.top + place.height);
  return {
    left: place.left + place.width / 2,
    top: under ? edge + LINE_HEIGHT : edge - LINE_HEIGHT * HALF - 2,
    anchor: "middle",
  };
}

/** One written figure, in the color of text and clear of what it crosses. */
function Figure({
  index,
  place,
  options,
}: {
  index: number;
  place: Place;
  options: FigureOptions;
}): ReactElement | null {
  const plot = usePlotArea();
  const { rows, horizontal, column, write, inside } = options;
  const row = rows[index];
  const text = row ? write(row, column) : "";
  if (text === "" || !plot) return null;
  const outside = horizontal
    ? besideText(place)
    : overText(index, { place, plot: plot.width, options });
  const at = inside ? insideText(text, { place, at: inside }) : outside;
  if (!at) return null;
  return (
    <text
      className={styles.figureText}
      data-clear={inside ? undefined : ""}
      dominantBaseline="central"
      fill="var(--foreground)"
      fontSize={FONT_SIZE}
      textAnchor={at.anchor}
      x={at.left}
      y={at.top}
    >
      {text}
    </text>
  );
}

/** Where the figures of a series go: in the parts of a pile, under the line that crosses bars. */
function insideOf(series: ChartSeries, { stacked, seat }: MarkOptions): FigureOptions["inside"] {
  if (stacked) return "middle";
  return series.mark === "bar" && seat.count < seat.series ? "top" : null;
}

function figures(series: ChartSeries, options: MarkOptions): ReactElement | null {
  const { write, rows, horizontal, seat } = options;
  const { column, mark } = series;
  if (!write) return null;
  const inside = insideOf(series, options);
  const figure = { write, rows, horizontal, seat, column, inside, line: mark !== "bar" };
  return (
    <LabelList
      content={({ x: left, y: top, width, height, value }) => (
        <Figure
          index={Number(value)}
          options={figure}
          place={{
            left: Number(left ?? 0),
            top: Number(top ?? 0),
            width: Number(width ?? 0),
            height: Number(height ?? 0),
          }}
        />
      )}
      // Parts without a height are left out of the list, so a label's own index is not its row's.
      dataKey={(row: Row) => rows.indexOf(row)}
    />
  );
}

function BarMark({
  series,
  color,
  options,
}: {
  series: ChartSeries;
  color: string;
  options: MarkOptions;
}): ReactElement {
  const { label, horizontal, stacked, rows, colorAt, write } = options;
  const written = write !== undefined && insideOf(series, options) !== null && !horizontal;
  return (
    <Bar
      {...commonProps(series, options)}
      fill={color}
      maxBarSize={written ? MAX_WRITTEN_BAR : MAX_BAR}
      radius={horizontal ? [0, BAR_RADIUS, BAR_RADIUS, 0] : [BAR_RADIUS, BAR_RADIUS, 0, 0]}
      {...(stacked ? STACKED_PART : {})}
    >
      {colorAt ? rows.map((row, index) => <Cell fill={colorAt(row)} key={String(index)} />) : null}
      {label ? (
        <LabelList
          dataKey={series.column}
          fill="var(--foreground)"
          fontSize={FONT_SIZE}
          formatter={(value) => (typeof value === "number" ? label(value) : "")}
          position={horizontal ? "right" : "top"}
        />
      ) : null}
      {figures(series, options)}
    </Bar>
  );
}

/** How big the dot of each point is: nothing on a dense line, but for what stands alone. */
function dotSizes(
  { rows, strong, lone, dense }: MarkOptions,
  area: boolean,
): (index: number) => number {
  return (index) => {
    const row = rows[index];
    if (row && strong?.(row)) return STRONG_RADIUS;
    return lone?.has(index) || !(area || dense) ? DOT_RADIUS : 0;
  };
}

export function SeriesMark({
  series,
  color,
  options,
}: {
  series: ChartSeries;
  color: string;
  options: MarkOptions;
}): ReactElement {
  const { lone, dense } = options;
  if (series.mark === "bar") return <BarMark color={color} options={options} series={series} />;
  const area = series.mark === "area";
  const dot = dotWhere(dotSizes(options, area), color);
  const common = {
    ...commonProps(series, options),
    connectNulls: lone === null,
    stroke: color,
    strokeWidth: LINE_WIDTH,
    type: "monotone" as const,
  };
  if (area)
    return (
      <Area {...common} dot={lone ? dot : false} fill={color} fillOpacity={AREA_OPACITY}>
        {figures(series, options)}
      </Area>
    );
  const plain = dense ? false : { fill: color, strokeWidth: 0, ["r"]: DOT_RADIUS };
  return (
    <Line {...common} dot={lone ? dot : plain}>
      {figures(series, options)}
    </Line>
  );
}
