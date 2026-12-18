import type {
  AssistantCell as Cell,
  AssistantColumn as Column,
  ChartStyle,
  ResultWindow,
} from "@lazuli/api";
import { sharesOneWhole } from "@lazuli/domain";
import { ASSISTANT_CHART_POINTS, ASSISTANT_EVERY_ROW } from "@lazuli/validators";

import copyPt from "../../i18n/pt";
import { tick } from "../catalog-blocks/format";
import type { ChartBlock, ChartSeries, ResultColumn } from "../catalog-blocks/spec";
import { chartShape, orderRows } from "../inicio/answer/chart-rules";
import {
  canDraw,
  formsFor,
  formWithout,
  isPiled,
  isRound,
  type ChartFacts,
  type ChartForm,
  type ChartRequest,
} from "./chart-form";
import {
  arrange,
  PLAIN,
  pointColors,
  runsInTime,
  seriesColors,
  REST,
  isHighlighted,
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
const MAX_POINTS = ASSISTANT_CHART_POINTS;
const MAX_CATEGORIES = 24;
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
  /**
   * What each measure adds up to in the whole result, by the server's account. Null when it did not
   * prove that they add up: no share is written then, nor offered as another form.
   */
  totals: ReadonlyMap<string, number> | null;
  /** The columns of the rows, with the codes behind their names. */
  series: Series[];
  time: boolean;
  style: ChartStyle;
  /** Whether a look was chosen; without one the product's own applies. */
  styled: boolean;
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

/**
 * How many rows to ask for, among the sizes the server reads. A split is read whole, its rows coming
 * in any order, and only all of them say how many categories there are and complete each one.
 */
export function chartRowLimit({ split, style }: ChartRequest): number {
  return split || style?.top || (style && style.sort !== "as-given")
    ? ASSISTANT_EVERY_ROW
    : MAX_POINTS;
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
      code: String(row[axes.category.name] ?? ""),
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
    code: String(values[Number(row.index)] ?? ""),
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
  const points = new Map<Cell, Map<string, number | null>>();
  for (const row of window.rows) {
    const point = row[axes.category.name] ?? null;
    const label = String(row[split.name] ?? "");
    const values = points.get(point) ?? new Map<string, number | null>();
    if (values.has(label)) return null;
    points.set(point, values.set(label, amount(row[measure.name], measure)));
  }
  return {
    rows: [...points].map(([point, values]) => ({
      category: categoryCell(point, axes),
      code: String(point ?? ""),
      ...Object.fromEntries(series.map(({ column, code }) => [column, values.get(code) ?? null])),
    })),
    series,
    total: points.size,
    repeated: false,
  };
}

const MONTHS = 12;
const YEAR_WIDTH = 4;
const MONTH_WIDTH = 7;
/** Past a lifetime of months, a gap is a mistyped date. */
const MAX_MONTHS = 600;

function monthNumber(month: string): number {
  const [year, number] = month.split("-").map(Number);
  return (year ?? 0) * MONTHS + (number ?? 1) - 1;
}

/** The months between two, both included, as `YYYY-MM`. */
function monthsBetween(first: string, last: string): string[] {
  const start = monthNumber(first);
  const length = Math.max(0, monthNumber(last) - start + 1);
  return Array.from({ length: Math.min(length, MAX_MONTHS) }, (_item, index) => {
    const month = start + index;
    const year = String(Math.floor(month / MONTHS)).padStart(YEAR_WIDTH, "0");
    return `${year}-${String((month % MONTHS) + 1).padStart(2, "0")}`;
  });
}

/**
 * Months the result does not mention keep their place on the axis, with nothing drawn: whether
 * they were zero or never recorded is not ours to say.
 */
function withEveryMonth(rows: readonly Point[]): Point[] {
  const months = rows.map((row) => row.category).toSorted();
  const [first, last] = [months[0], months.at(-1)];
  if (!first || !last || months.some((month) => month.length !== MONTH_WIDTH)) return [...rows];
  const known = new Set(months);
  const span = monthsBetween(first, last);
  if (span.at(-1) !== last) return [...rows];
  const missing = span.filter((month) => !known.has(month));
  return [...rows, ...missing.map((month) => ({ category: month, code: month }))].toSorted(
    (left, right) => left.category.localeCompare(right.category),
  );
}

/** The server's totals, in the unit of the screen. A split read in part has incomplete categories. */
function totalsFrom(
  { measureTotals }: ChartRequest,
  { window, axes }: { window: ResultWindow; axes: Axes },
): ChartModel["totals"] {
  if (!measureTotals || (axes.split && window.rows.length < window.total)) return null;
  const totals = new Map<string, number>();
  for (const [index, measure] of axes.measures.entries()) {
    const total = amount(measureTotals[measure.name], measure);
    if (total === null) return null;
    totals.set(seriesColumn(index), total);
  }
  return totals;
}

type Measured = { axes: Axes; totals: ChartModel["totals"] };

function factsOf({ rows, series, repeated }: Plotted, { axes, totals }: Measured): ChartFacts {
  const [measure] = axes.measures;
  const percent = measureKind(measure) === "percent";
  const values = rows.flatMap((row) =>
    series.map(({ column }) => {
      const value = row[column];
      return typeof value === "number" ? value : null;
    }),
  );
  return {
    time: axes.time,
    points: rows.length,
    repeated,
    split: axes.split !== null,
    divided: axes.split !== null || axes.measures.length > 1,
    series: series.length,
    percent,
    summable: totals !== null,
    oneWhole: sharesOneWhole(
      { name: measure.name, unit: percent ? "percent" : measure.unit },
      values.filter((value) => value !== null),
    ),
    wholes: rows.map((row) =>
      wholeOf(
        row,
        series.map(({ column }) => column),
      ),
    ),
    values,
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

/** The largest series under their own names, and the others added up into one at the end. */
function withRest(plotted: Plotted, shown: number): Plotted {
  const { rows, series } = plotted;
  const weight = ({ column }: Series): number =>
    rows.reduce((sum, row) => sum + Number(row[column] ?? 0), 0);
  const largest = new Set(
    series.toSorted((left, right) => weight(right) - weight(left)).slice(0, shown),
  );
  const rest = series.filter((one) => !largest.has(one)).map(({ column }) => column);
  const kept = series.filter((one) => largest.has(one));
  const last = seriesColumn(kept.length);
  return {
    ...plotted,
    rows: rows.map((row) => ({
      category: row.category,
      code: row.code,
      ...Object.fromEntries(
        kept.map(({ column }, index) => [seriesColumn(index), row[column] ?? null]),
      ),
      [last]: wholeOf(row, rest),
    })),
    series: [
      ...kept.map((one, index) => ({ ...one, column: seriesColumn(index) })),
      { column: last, label: copyPt.assistantOthers, code: REST },
    ],
  };
}

function plottedFrom(
  { foldedSeries }: ChartRequest,
  { window, axes }: { window: ResultWindow; axes: Axes },
): Plotted | null {
  const { split } = axes;
  if (!split) return measuresPlotted(window, axes);
  const plotted = splitPlotted(window, { ...axes, split });
  return plotted && foldedSeries ? withRest(plotted, foldedSeries.shown) : plotted;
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
  { plotted, chosen, ...measured }: Measured & { plotted: Plotted; chosen: ChartForm | null },
): { form: ChartForm; asked: ChartForm } {
  const limited = { ...plotted, rows: plotted.rows.slice(0, MAX_CATEGORIES) };
  const asked =
    part.form ?? formWithout(factsOf(plotted, measured), liesDown(limited, measured.axes.time));
  return { form: chosen ?? asked, asked };
}

/**
 * The rows as drawn: those of a timeline keep the months that have no record. A heat map does not:
 * its empty cells already say so, and the months added could pass the number of cells it holds.
 */
function drawnRows(
  { rows, repeated }: Plotted,
  { axes, style, form }: { axes: Axes; style: ChartStyle; form: ChartForm },
): Point[] {
  const { time } = axes;
  const ordered = ["as-given", "label"].includes(style.sort) || runsInTime({ form, time });
  const spaced = !isRound(form) && form !== "heatmap";
  return time && ordered && !repeated && spaced ? withEveryMonth(rows) : rows;
}

/** Nothing stands out when what was highlighted went into "Outros": the rest is not background. */
function highlightIn(rows: readonly Point[], { highlight }: ChartStyle): string[] {
  return rows.some((row) => isHighlighted(row, highlight)) ? [...highlight] : [];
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
  const plotted = axes && plottedFrom(part, { window, axes });
  if (!plotted) return null;
  const asStyled = part.style ?? PLAIN;
  const totals = totalsFrom(part, { window, axes });
  const { form, asked } = formOf(part, { plotted, axes, totals, chosen });
  const shown = arranged(plotted, { axes, style: asStyled, form });
  const facts = factsOf(shown, { axes, totals });
  if (shown.rows.length > 0 && !canDraw(form, facts)) return null;
  const rows = drawnRows(shown, { axes, style: asStyled, form });
  const style = { ...asStyled, highlight: highlightIn(rows, asStyled) };
  return {
    ...lookOf({ ...shown, rows }, { axes, style, form }),
    block: blockOf(part, { form, series: shown.series }),
    columns: columnsOf(shown, axes),
    rows,
    time: axes.time,
    totals,
    style,
    styled: Boolean(part.style),
    reference: amount(part.referenceValue, axes.measures[0]),
    form,
    forms: formsFor(facts, asked),
    ...counted({ plotted, shown }),
  };
}

/** With a tail added up, nothing is left out. */
function counted({
  plotted,
  shown,
}: {
  plotted: Plotted;
  shown: Plotted;
}): Pick<ChartModel, "shown" | "total"> {
  const { total } = plotted;
  const whole = shown.rows.some(({ code }) => code === REST);
  return { shown: whole ? total : shown.rows.length, total };
}

function lookOf(
  { rows, series }: Plotted,
  { axes, style, form }: { axes: Axes; style: ChartStyle; form: ChartForm },
): Pick<ChartModel, "series" | "colors" | "pointColors" | "parts" | "measure" | "kind"> {
  const [measure] = axes.measures;
  return {
    series,
    colors: seriesColors(series, style.palette),
    pointColors: pointColors(rows, { style, form }),
    parts: axes.split !== null || isPiled(form),
    measure: axes.measures.length > 1 ? null : present(measure).label,
    kind: measureKind(measure),
  };
}

function blockOf(
  part: ChartRequest,
  { form, series }: { form: ChartForm; series: readonly Series[] },
): ChartBlock {
  return {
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
  };
}
