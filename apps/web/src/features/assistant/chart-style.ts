import type { ChartStyle } from "@lazuli/api";

import copyPt from "../../i18n/pt";
import { formatAxis } from "../catalog-blocks/format";
import type { Row } from "../catalog-blocks/spec";
import { orderRows, rangeRank } from "../inicio/answer/chart-rules";
import { isRound, isTimeline, type ChartForm } from "./chart-form";
import { formatAmount } from "./columns";

/*
 * How a chart looks, from the closed catalog the engine may choose from: the order and number of
 * its categories, its colors and the figures written on it. Every number is the result's own.
 */

export const PLAIN: ChartStyle = {
  sort: "as-given",
  top: null,
  labels: "none",
  legend: "auto",
  highlight: [],
  reference: null,
  palette: "categorical",
  subtitle: null,
};

/** A point of the chart: its name as read, the code behind it, and a value for each series. */
export type Point = Row & { category: string; code: string };
/** A column of the points, under the name the legend gives it. */
export type Series = { column: string; label: string; code: string };

/** The first series, and the one hue of every scale. */
const BLUE = "var(--chart-1)";
export const REST = "__rest__";
const FULL = 100;
/** The rank `rangeRank` gives to "não informado". */
const UNINFORMED = 3;

/**
 * The system's series in order. Past the five hues come other steps of the same ones, each told
 * apart from its neighbours under colour blindness too; a legend always names them.
 */
const SERIES_COLORS = [
  BLUE,
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-gold)",
  "color-mix(in oklab, var(--chart-1) 65%, var(--foreground))",
  "color-mix(in oklab, var(--chart-4) 65%, var(--foreground))",
];
const UNINFORMED_COLOR = "color-mix(in oklab, var(--muted-foreground) 70%, var(--card))";
/** What stands behind the highlighted ones. */
const BACKGROUND_COLOR = "color-mix(in oklab, var(--muted-foreground) 40%, var(--card))";
/** Only for what is paid, due or late: these colors mean good, attention and bad. */
const STATUS_COLORS: ReadonlyMap<string, string> = new Map([
  ["PAID", "var(--success)"],
  ["DUE_THIS_MONTH", "var(--warning)"],
  ["OVERDUE", "var(--destructive)"],
  ["UPCOMING", BLUE],
  ["WAIVED", UNINFORMED_COLOR],
]);
/** The palest step of one hue still seen as a mark. */
const PALEST = 45;

function numberIn(row: Row, column: string): number | null {
  const value = row[column];
  return typeof value === "number" ? value : null;
}

/** A row's whole, or null when it has no number at all. */
export function wholeOf(row: Row, columns: readonly string[]): number | null {
  const values = columns.map((column) => numberIn(row, column)).filter((value) => value !== null);
  return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0);
}

function byValue(rows: readonly Point[], columns: readonly string[]): Point[] {
  const weight = (row: Point): number => wholeOf(row, columns) ?? Number.NEGATIVE_INFINITY;
  return rows.toSorted((left, right) => weight(right) - weight(left));
}

type Order = {
  style: ChartStyle;
  form: ChartForm;
  series: readonly Series[];
  time: boolean;
  /** Whether the series are parts of the category, so that its sum is what ranks it. */
  parts: boolean;
};

/** Time runs forward under a line whatever the order asked for. */
export function runsInTime({ form, time }: Pick<Order, "form" | "time">): boolean {
  return time && (isTimeline(form) || form === "combo");
}

function sorted(rows: readonly Point[], order: Order): Point[] {
  const { style, series, parts, form } = order;
  const measures = series.map(({ column }) => column);
  const ranked = parts ? measures : measures.slice(0, 1);
  if (!runsInTime(order)) {
    if (style.sort === "value-desc") return byValue(rows, ranked);
    if (style.sort === "value-asc") return byValue(rows, ranked).toReversed();
    if (style.sort === "label")
      return rows.toSorted((left, right) =>
        left.category.localeCompare(right.category, "pt-BR", { numeric: true }),
      );
  }
  const bars = !isTimeline(form);
  const natural = { category: "category", measure: "value", bars, series: series.length };
  return orderRows(rows, natural) as Point[];
}

function restOf(rows: readonly Point[], series: readonly Series[]): Point {
  return {
    category: copyPt.assistantOthers,
    code: REST,
    ...Object.fromEntries(
      series.map(({ column }) => [
        column,
        wholeOf(
          Object.fromEntries(rows.map((row, index) => [String(index), row[column] ?? null])),
          rows.map((_row, index) => String(index)),
        ),
      ]),
    ),
  };
}

/** The points in the order asked, the ones past `top` added up at the end, `limit` at most. */
export function arrange(
  rows: readonly Point[],
  { limit, ...order }: Order & { limit: number },
): Point[] {
  const { sort, top } = order.style;
  if (top !== null && top < rows.length && !runsInTime(order)) {
    const all = sorted(rows, order);
    return [...all.slice(0, top), restOf(all.slice(top), order.series)];
  }
  // Without an order to apply, what is cut is what the result put last.
  if (sort === "as-given" && !order.time) return sorted(rows.slice(0, limit), order);
  return sorted(rows, order).slice(0, limit);
}

/** A color for each name, in the palette's order; what nobody informed stays grey. */
export function colorsFor(labels: readonly string[]): string[] {
  let next = 0;
  return labels.map((label) => {
    if (rangeRank(label)?.group === UNINFORMED || label === copyPt.assistantOthers)
      return UNINFORMED_COLOR;
    const color = SERIES_COLORS[next % SERIES_COLORS.length] ?? UNINFORMED_COLOR;
    next += 1;
    return color;
  });
}

/** One hue, from its full strength at 1 to its palest step at 0. */
function shade(strength: number): string {
  const share = Math.round(PALEST + (FULL - PALEST) * strength);
  return `color-mix(in oklab, ${BLUE} ${String(share)}%, var(--card))`;
}

/** The strongest a cell gets with its figure still read over it, in both themes. */
const WARMEST = 60;
const COOLEST = 8;

/** The color of a heat map's cell; a cell out of the highlight keeps its strength without the hue. */
export function heatShade(strength: number, faded = false): string {
  const share = Math.round(COOLEST + (WARMEST - COOLEST) * strength);
  const hue = faded ? "var(--muted-foreground)" : BLUE;
  return `color-mix(in oklab, ${hue} ${String(faded ? share / 2 : share)}%, var(--card))`;
}

/** A part with its figure written over it: softer, so the figure is read on every hue. */
export function underFigure(color: string): string {
  return `color-mix(in oklab, ${color} ${String(WARMEST)}%, var(--card))`;
}

/** A part of a category that stands behind the highlighted ones: its own hue, nearly gone. */
export function behind(color: string): string {
  return `color-mix(in oklab, ${color} ${String(FAINT)}%, var(--card))`;
}
const FAINT = 28;

function shadesInOrder(count: number): string[] {
  return Array.from({ length: count }, (_item, index) => shade(1 - index / Math.max(count - 1, 1)));
}

type Named = { label: string; code: string };

function statusColor({ code }: Named): string {
  return STATUS_COLORS.get(code) ?? UNINFORMED_COLOR;
}

export function seriesColors(series: readonly Named[], palette: ChartStyle["palette"]): string[] {
  const known = series.some(({ code }) => STATUS_COLORS.has(code));
  if (palette === "status" && known) return series.map((one) => statusColor(one));
  return palette === "sequential"
    ? shadesInOrder(series.length)
    : colorsFor(series.map(({ label }) => label));
}

export function isHighlighted(
  { code, category }: Pick<Point, "code" | "category">,
  highlight: readonly string[],
): boolean {
  return highlight.includes(String(code)) || highlight.includes(category);
}

function shadesByValue(rows: readonly Point[]): string[] {
  const values = rows.map((row) => Math.abs(numberIn(row, "value") ?? 0));
  const most = Math.max(...values, Number.MIN_VALUE);
  return values.map((value) => shade(value / most));
}

/** The color of each point, where the points and not the series are told apart by it. */
export function pointColors(
  rows: readonly Point[],
  { style, form }: { style: ChartStyle; form: ChartForm },
): string[] {
  const named = rows.map(({ category, code }) => ({ label: category, code }));
  const { palette, highlight } = style;
  const plain = rows.map(({ code }) => (code === REST ? UNINFORMED_COLOR : BLUE));
  const colors = {
    categorical: isRound(form) ? seriesColors(named, "categorical") : plain,
    sequential: shadesByValue(rows),
    status: named.map((one) => statusColor(one)),
  }[palette];
  if (highlight.length === 0) return colors;
  return colors.map((color, index) => {
    const row = rows[index];
    return row && isHighlighted(row, highlight) ? color : BACKGROUND_COLOR;
  });
}

/** The sum of each measure over the whole result. */
export function totalsOf(
  rows: readonly Point[],
  series: readonly Series[],
): ReadonlyMap<string, number> {
  return new Map(
    series.map(({ column }) => [
      column,
      rows.reduce((sum, row) => sum + (numberIn(row, column) ?? 0), 0),
    ]),
  );
}

type Kind = "money" | "percent" | "number";
const THOUSAND = 1000;

/** A value as it is written on a mark: thousands of reais in short, anything else in full. */
export function shortAmount(value: number, kind: Kind): string {
  if (kind === "money" && Math.abs(value) >= THOUSAND) return formatAxis({ value, type: kind });
  return formatAmount({ value, type: kind });
}

const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0 });

export function shareText(value: number, whole: number): string {
  return percent.format(whole === 0 ? 0 : value / whole);
}

/**
 * What is written on a mark. A share is of the category when its series are parts of it, else of
 * the whole measure, drawn or not; a measure in percent has no other share to give.
 */
export function markWriter(
  labels: ChartStyle["labels"],
  {
    totals,
    kind,
    series,
    parts,
  }: {
    totals: ReadonlyMap<string, number>;
    kind: Kind;
    series: readonly Series[];
    parts: boolean;
  },
): ((row: Row, column: string) => string) | undefined {
  if (labels === "none") return undefined;
  const columns = series.map(({ column }) => column);
  return (row, column) => {
    const value = numberIn(row, column);
    if (value === null) return "";
    const written = shortAmount(value, kind);
    if (labels === "value" || kind === "percent") return written;
    const whole = parts ? wholeOf(row, columns) : totals.get(column);
    const share = shareText(value, whole ?? 0);
    return labels === "percent" ? share : `${written} · ${share}`;
  };
}
