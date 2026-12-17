import type {
  AssistantCell as Cell,
  AssistantColumn as Column,
  ChartStyle,
  ResultWindow,
} from "@lazuli/api";

import { tick } from "../catalog-blocks/format";
import type { ChartBlock, ChartSeries, ResultColumn } from "../catalog-blocks/spec";
import { chartShape, orderRows } from "../inicio/answer/chart-rules";
import {
  canDraw,
  formsFor,
  formWithout,
  isPiled,
  type ChartFacts,
  type ChartForm,
  type ChartRequest,
} from "./chart-form";
import {
  arrange,
  PLAIN,
  pointColors,
  seriesColors,
  wholeOf,
  type Point,
  type Series,
} from "./chart-style";
import { amount, formatCell, present } from "./columns";

export type { ChartRequest } from "./chart-form";

/*
 * A chart part as the product's own charts read it. The engine names the columns and the form; the
 * rows come from the checked result. A form the data cannot carry is refused, never swapped.
 */

/** Past these the chart stops being readable, and the rest is said in words. */
export const MAX_POINTS = 120;
const MAX_CATEGORIES = 24;
const EVERY_ROW = 5000;
const DAY_OR_MONTH = [/^\d{4}-\d{2}$/u, /^\d{4}-\d{2}-\d{2}$/u];
export type ChartModel = {
  block: ChartBlock;
  columns: ResultColumn[];
  rows: Point[];
  /** What is measured, in the reader's words; null when the legend names several measures. */
  measure: string | null;
  kind: "money" | "percent" | "number";
  /** One color per series of `block`, in its order. */
  colors: string[];
  /** One color per row, where the rows are told apart by it: the parts of a ring, single bars. */
  pointColors: string[];
  /** Whether the series add up to their category. */
  parts: boolean;
  style: ChartStyle;
  /** The mean or the median of every value of the result, not only of the ones drawn. */
  reference: number | null;
  form: ChartForm;
  /** The forms that serve this data, the drawn one included. */
  forms: ChartForm[];
  /** How many categories are drawn, and how many the result has. */
  shown: number;
  total: number;
};

/** The columns a part reads, in the order the server is asked for them. */
export function chartColumns(part: ChartRequest): string[] {
  return [part.x, part.y, ...(part.extra ?? []), ...(part.split ? [part.split] : [])];
}

/** How many rows a part needs, from the sizes the server reads: a tail is added up whole. */
export function chartRowLimit({ split, style }: ChartRequest): number {
  return split || style?.top || (style && style.sort !== "as-given") ? EVERY_ROW : MAX_POINTS;
}

function isDate(value: Cell | undefined): boolean {
  return typeof value === "string" && DAY_OR_MONTH.some((pattern) => pattern.test(value));
}

function measureKind(measure: Column): ChartModel["kind"] {
  const { kind } = present(measure);
  return kind === "money" || kind === "percent" ? kind : "number";
}

type Axes = {
  category: Column;
  /** `y` and the other measures. */
  measures: readonly [Column, ...Column[]];
  split: Column | null;
  time: boolean;
};

function axesOf(part: ChartRequest, window: ResultWindow): Axes | null {
  const named = (name: string): Column | undefined =>
    window.columns.find((column) => column.name === name);
  const category = named(part.x);
  const [first, ...others] = [part.y, ...(part.extra ?? [])].map((name) => named(name));
  const split = part.split ? named(part.split) : null;
  if (!category || split === undefined || first?.type !== "number") return null;
  const measured = others.filter((column) => column?.type === "number");
  if (measured.length < others.length) return null;
  const time = window.rows.length > 0 && window.rows.every((row) => isDate(row[part.x]));
  return {
    category,
    measures: [first, ...measured.filter((column) => column !== undefined)],
    split,
    time,
  };
}

/** Rows ready to draw, each measure or split value in a column of its own. */
type Plotted = {
  rows: Point[];
  series: Series[];
  total: number;
  /** A category that comes in more than one row; two people may share a name and not be one. */
  repeated: boolean;
};

function seriesColumn(index: number): string {
  return index === 0 ? "value" : `value${String(index)}`;
}

function categoryCell(value: Cell | undefined, { category, time }: Axes): string {
  return time ? String(value) : formatCell(value, category);
}

function measuresPlotted(window: ResultWindow, axes: Axes): Plotted {
  return {
    rows: window.rows.map((row) => ({
      category: categoryCell(row[axes.category.name], axes),
      code: row[axes.category.name] ?? null,
      ...Object.fromEntries(
        axes.measures.map((measure, index) => [
          seriesColumn(index),
          amount(row[measure.name], measure),
        ]),
      ),
    })),
    series: axes.measures.map((measure, index) => ({
      column: seriesColumn(index),
      label: present(measure).label,
      code: measure.name,
    })),
    total: window.total,
    repeated: new Set(window.rows.map((row) => row[axes.category.name])).size < window.rows.length,
  };
}

/** The split's values as the legend lists them: bands in their order, the rest as they came. */
function splitSeries(window: ResultWindow, split: Column): Series[] {
  const values = [...new Set(window.rows.map((row) => row[split.name] ?? null))];
  const named = values.map((value, index) => ({ label: formatCell(value, split), index }));
  const order = { category: "label", measure: undefined, bars: false, series: values.length };
  return orderRows(named, order).map((row, position) => ({
    code: values[Number(row.index)] ?? null,
    label: String(row.label),
    column: seriesColumn(position),
  }));
}

/** Null when a point repeats a series. */
function splitPlotted(window: ResultWindow, axes: Axes & { split: Column }): Plotted | null {
  const { split } = axes;
  const [measure] = axes.measures;
  const series = splitSeries(window, split);
  // Read by value, not by name: two people may share one.
  const points = new Map<Cell, Map<Cell, number | null>>();
  for (const row of window.rows) {
    const point = row[axes.category.name] ?? null;
    const label = row[split.name] ?? null;
    const values = points.get(point) ?? new Map<Cell, number | null>();
    if (values.has(label)) return null;
    points.set(point, values.set(label, amount(row[measure.name], measure)));
  }
  return {
    rows: [...points].map(([point, values]) => ({
      category: categoryCell(point, axes),
      code: point,
      ...Object.fromEntries(series.map(({ column, code }) => [column, values.get(code) ?? null])),
    })),
    series,
    total: window.rows.length >= window.total ? points.size : window.total,
    repeated: false,
  };
}

function factsOf({ rows, series, repeated }: Plotted, axes: Axes): ChartFacts {
  return {
    time: axes.time,
    points: rows.length,
    repeated,
    split: axes.split !== null,
    divided: axes.split !== null || axes.measures.length > 1,
    series: series.length,
    percent: measureKind(axes.measures[0]) === "percent",
    values: rows.flatMap((row) =>
      series.map(({ column }) => {
        const value = row[column];
        return typeof value === "number" ? value : null;
      }),
    ),
    wholes: rows.map((row) =>
      wholeOf(
        row,
        series.map(({ column }) => column),
      ),
    ),
  };
}

const MARKS: Record<ChartForm, ChartSeries["mark"]> = {
  bar: "bar",
  "bar-horizontal": "bar",
  stacked: "bar",
  line: "line",
  area: "area",
  ring: "bar",
  pie: "bar",
  "stacked-100": "bar",
  combo: "bar",
  heatmap: "bar",
};

function liesDown({ rows, series }: Plotted, time: boolean): boolean {
  const labels = rows.map((row) => tick(row.category ?? null));
  return chartShape({ labels, bars: true, time, base: 0, series: series.length }).horizontal;
}

function plottedFrom(window: ResultWindow, axes: Axes): Plotted | null {
  const { split } = axes;
  return split ? splitPlotted(window, { ...axes, split }) : measuresPlotted(window, axes);
}

function columnsOf({ series }: Plotted, axes: Axes): ResultColumn[] {
  const type = measureKind(axes.measures[0]);
  return [
    {
      name: "category",
      label: present(axes.category).label,
      type: axes.time ? "date" : "category",
      identifiesPerson: false,
    },
    ...series.map(({ column, label }) => ({ name: column, label, type, identifiesPerson: false })),
  ];
}

/** A combo draws its second measure as a line over the bars of the first. */
function markOf(form: ChartForm, index: number): ChartSeries["mark"] {
  return form === "combo" && index > 0 ? "line" : MARKS[form];
}

function arranged(
  plotted: Plotted,
  { axes, style, form }: { axes: Axes; style: ChartStyle; form: ChartForm },
): Plotted {
  const parts = axes.split !== null || isPiled(form);
  const limit = axes.time ? MAX_POINTS : MAX_CATEGORIES;
  const order = { style, form, series: plotted.series, time: axes.time, parts, limit };
  return { ...plotted, rows: arrange(plotted.rows, order) };
}

/** The form to draw, and what the data says about every other one. */
function formOf(
  part: ChartRequest,
  { plotted, axes, chosen }: { plotted: Plotted; axes: Axes; chosen: ChartForm | null },
): { form: ChartForm; asked: ChartForm } {
  const limited = { ...plotted, rows: plotted.rows.slice(0, MAX_CATEGORIES) };
  const asked = part.form ?? formWithout(factsOf(plotted, axes), liesDown(limited, axes.time));
  return { form: chosen ?? asked, asked };
}

/**
 * Null when the chart cannot be drawn as asked: a column missing, a measure that is not a number,
 * or a form these values cannot carry. `chosen` is the form the person picked over the asked one.
 */
export function chartModel(
  part: ChartRequest,
  { window, chosen = null }: { window: ResultWindow; chosen?: ChartForm | null },
): ChartModel | null {
  const axes = axesOf(part, window);
  const plotted = axes && plottedFrom(window, axes);
  if (!plotted) return null;
  const style = part.style ?? PLAIN;
  const { form, asked } = formOf(part, { plotted, axes, chosen });
  const shown = arranged(plotted, { axes, style, form });
  const facts = factsOf(shown, axes);
  if (shown.rows.length > 0 && !canDraw(form, facts)) return null;
  const { rows, series } = shown;
  const [measure] = axes.measures;
  return {
    block: {
      type: "chart",
      result: part.result,
      title: part.title,
      layout: isPiled(form) ? "stacked" : "grouped",
      category: "category",
      series: series.map(({ column, label }, index) => ({
        column,
        label,
        mark: markOf(form, index),
      })),
    },
    columns: columnsOf(shown, axes),
    rows,
    measure: axes.measures.length > 1 ? null : present(measure).label,
    kind: measureKind(measure),
    colors: seriesColors(series, style.palette),
    pointColors: pointColors(rows, { style, form }),
    parts: axes.split !== null || isPiled(form),
    style,
    reference: amount(part.referenceValue, measure),
    form,
    forms: formsFor(facts, asked),
    // With a tail added up, nothing is left out.
    shown: rows.length < plotted.rows.length && style.top !== null ? plotted.total : rows.length,
    total: plotted.total,
  };
}
