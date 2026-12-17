"use client";

import type { Key, ReactElement } from "react";
import { Area, Bar, Cell, LabelList, Line, usePlotArea } from "recharts";

import type { ChartSeries, Row } from "../../catalog-blocks/spec";
import { drawIn } from "../../catalog-blocks/use-motion";

/* The marks of an answer's chart: bars, lines and areas, and the figures written on them. */

const BAR_RADIUS = 3;
const MAX_BAR = 28;
export const FONT_SIZE = 12;
const LINE_WIDTH = 2;
const DOT_RADIUS = 2.5;
const STRONG_RADIUS = 5;
const AREA_OPACITY = 0.16;
/** Parts of one bar: square, with the card showing between them. */
const STACKED_PART = { radius: 0, stroke: "var(--card)", strokeWidth: 1.5 };
/** What a written figure takes: the width of a character, and the room around a line of them. */
const CHARACTER = 6.8;
const ROOM = 8;
const LINE_HEIGHT = 16;
const OFFSET = 6;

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
  /** How many figures share a category's room, and which one this is. */
  seat: { index: number; count: number };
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

type Seat = {
  x?: number | string | undefined;
  y?: number | string | undefined;
  width?: number | string | undefined;
  height?: number | string | undefined;
  index?: number | undefined;
};

type FigureOptions = Pick<MarkOptions, "rows" | "horizontal" | "seat"> & {
  column: string;
  write: Write;
  inside: boolean;
  line: boolean;
};

function longest(rows: readonly Row[], { write, column }: Pick<FigureOptions, "write" | "column">) {
  return Math.max(...rows.map((row) => write(row, column).length), 1) * CHARACTER;
}

/**
 * One written figure. Inside a part it needs the part to hold it. Outside, where the categories
 * are narrower than the figures, one in every few is written, evenly; the note has the others.
 */
function Figure({
  rows,
  horizontal,
  seat,
  column,
  write,
  inside,
  line,
  ...place
}: FigureOptions & Seat): ReactElement | null {
  const plot = usePlotArea();
  const index = place.index ?? -1;
  const row = rows[index];
  const text = row ? write(row, column) : "";
  if (!row || text === "" || !plot) return null;
  const box = {
    left: Number(place.x ?? 0),
    top: Number(place.y ?? 0),
    width: Number(place.width ?? 0),
    height: Number(place.height ?? 0),
  };
  if (inside) {
    const fits =
      Math.abs(box.width) >= text.length * CHARACTER + ROOM / 2 &&
      Math.abs(box.height) >= LINE_HEIGHT;
    return fits ? (
      <FigureText
        anchor="middle"
        left={box.left + box.width / 2}
        text={text}
        top={box.top + box.height / 2}
      />
    ) : null;
  }
  if (horizontal)
    return (
      <FigureText
        anchor={box.width < 0 ? "end" : "start"}
        left={box.left + box.width + (box.width < 0 ? -OFFSET : OFFSET)}
        text={text}
        top={box.top + box.height / 2}
      />
    );
  const room = plot.width / rows.length / (line ? 1 : seat.count);
  const every = Math.ceil((longest(rows, { write, column }) + ROOM) / room);
  if (index % every !== 0) return null;
  const under = line && seat.index % 2 === 1;
  return (
    <FigureText
      anchor="middle"
      left={box.left + box.width / 2}
      text={text}
      top={under ? box.top + LINE_HEIGHT : Math.min(box.top, box.top + box.height) - OFFSET - 2}
    />
  );
}

function FigureText({
  left,
  top,
  text,
  anchor,
}: {
  left: number;
  top: number;
  text: string;
  anchor: "start" | "middle" | "end";
}): ReactElement {
  return (
    <text
      dominantBaseline="central"
      fill="var(--foreground)"
      fontSize={FONT_SIZE}
      pointerEvents="none"
      textAnchor={anchor}
      x={left}
      y={top}
    >
      {text}
    </text>
  );
}

/** The figures of a series, over its marks and not over another series' line. */
function figures(
  series: ChartSeries,
  { write, rows, horizontal, seat, stacked }: MarkOptions,
): ReactElement | null {
  if (!write) return null;
  const options = {
    write,
    rows,
    horizontal,
    seat,
    column: series.column,
    inside: stacked,
    line: series.mark !== "bar",
  };
  return (
    <LabelList
      content={({ x: left, y: top, width, height, index }) => (
        <Figure {...options} height={height} index={index} width={width} x={left} y={top} />
      )}
      dataKey={series.column}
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
  const { label, horizontal, stacked, rows, colorAt } = options;
  return (
    <Bar
      {...commonProps(series, options)}
      fill={color}
      maxBarSize={MAX_BAR}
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
