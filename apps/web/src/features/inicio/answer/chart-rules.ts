import type { CellValue, ColumnType, Row } from "../../catalog-blocks/spec";

/*
 * How an answer's chart is laid out so it says something (issue #365): categories in their natural
 * order, a value axis that makes differences readable, and a shape that holds 24 months, 20 stages
 * or long names. Pure rules, shared by chat answers and pinned charts; the chart component only
 * applies them.
 */

const MONTH = /^\d{4}-\d{2}(-\d{2})?$/u;
const NUMBER = /\d+(?:[.,]\d+)?/u;
const NUMBERS = /\d+(?:[.,]\d+)?/gu;
// `\b` treats "é" as a non-word character, so the words end on a space or the end instead.
const UP_TO = /^(até|ate|menos de|up to|under)(?=\s|$)/iu;
const OR_MORE = /(ou mais|ou acima|\+|or more|and over)\s*(anos|dias|meses|years|days|months)?$/iu;
const MORE_THAN = /^(mais de|acima de|over|more than)(?=\s|$)/iu;
/** A range: "12 a 17 anos", "1-15 dias", "16–30 dias". */
const RANGE = /^\d+(?:[.,]\d+)?\s*(a|-|–|to)\s*\d+/iu;
const NOT_INFORMED = /(não informad|nao informad|sem informação|not informed|unknown)/iu;

type Rank = { group: number; value: number };

/**
 * The rank of a range label: "Até 11 anos" before "12 a 17 anos" before "18 anos ou mais",
 * "1-15 dias" before "Mais de 90 dias"; "não informado" always last. Null for any other label.
 */
export function rangeRank(label: string): Rank | null {
  const text = label.trim();
  if (NOT_INFORMED.test(text)) return { group: 3, value: 0 };
  const number = NUMBER.exec(text);
  if (number === null) return null;
  const value = Number(number[0].replace(",", "."));
  if (UP_TO.test(text)) return { group: 0, value };
  if (OR_MORE.test(text) || MORE_THAN.test(text)) return { group: 2, value };
  if (RANGE.test(text)) return { group: 1, value };
  return null;
}

function compareRanks(left: Rank, right: Rank): number {
  return left.group === right.group ? left.value - right.value : left.group - right.group;
}

/** The label with its numbers replaced: "Estágio 2" and "Estágio 10" share "Estágio #". */
function template(label: string): string {
  return label.trim().replaceAll(NUMBERS, "#");
}

function firstNumber(label: string): number {
  const match = NUMBER.exec(label);
  return match === null ? 0 : Number(match[0].replace(",", "."));
}

function alphabetical(labels: readonly string[]): boolean {
  return labels.every(
    (label, index) => index === 0 || (labels[index - 1] ?? "").localeCompare(label, "pt-BR") <= 0,
  );
}

export type CategoryOrder = "time" | "range" | "numbered" | "ranked" | "as-given";

/**
 * Which order the categories take:
 * - `time`: months or days, chronologically;
 * - `range`: age or delay bands ("Até 11", "12 a 17", "18 ou mais", "não informado" last);
 * - `numbered`: one label with a varying number ("Estágio 2" before "Estágio 10");
 * - `ranked`: names the catalog sent alphabetically under one bar series, largest first, so the
 *   leader is on top (teachers, payment methods);
 * - `as-given`: anything else keeps the catalog's order, which already means something (stages).
 */
/** Beyond this many names, alphabetical bars or long labels are rearranged. */
const FEW_CATEGORIES = 3;

/** `range` or `numbered` when the informed labels (more than one) all follow that pattern. */
function informedOrder(informed: readonly string[]): "range" | "numbered" | null {
  if (informed.length <= 1) return null;
  if (informed.every((label) => rangeRank(label) !== null)) return "range";
  const templates = new Set(informed.map((label) => template(label)));
  if (templates.size === 1 && [...templates][0]?.includes("#")) return "numbered";
  return null;
}

export function categoryOrder(
  values: readonly CellValue[],
  { bars, series }: { bars: boolean; series: number },
): CategoryOrder {
  const labels = values.filter((value): value is string => typeof value === "string");
  if (labels.length === 0) return "as-given";
  if (labels.every((label) => MONTH.test(label))) return "time";
  const informed = informedOrder(labels.filter((label) => !NOT_INFORMED.test(label)));
  if (informed !== null) return informed;
  if (bars && series === 1 && labels.length > FEW_CATEGORIES && alphabetical(labels))
    return "ranked";
  return "as-given";
}

/** The rows in the order `categoryOrder` chose; `measure` ranks nominal bars. */
export function orderRows(
  rows: readonly Row[],
  {
    category,
    measure,
    bars,
    series,
  }: { category: string; measure: string | undefined; bars: boolean; series: number },
): Row[] {
  const order = categoryOrder(
    rows.map((row) => row[category] ?? null),
    { bars, series },
  );
  const label = (row: Row): string => String(row[category] ?? "");
  if (order === "time")
    return rows.toSorted((left, right) => label(left).localeCompare(label(right)));
  if (order === "range")
    return rows.toSorted((left, right) => {
      const first = rangeRank(label(left)) ?? { group: 1, value: 0 };
      const second = rangeRank(label(right)) ?? { group: 1, value: 0 };
      return compareRanks(first, second);
    });
  if (order === "numbered")
    return rows.toSorted((left, right) => {
      const absent =
        Number(NOT_INFORMED.test(label(left))) - Number(NOT_INFORMED.test(label(right)));
      return absent === 0 ? firstNumber(label(left)) - firstNumber(label(right)) : absent;
    });
  if (order === "ranked" && measure !== undefined) {
    const value = (row: Row): number => {
      const cell = row[measure];
      return typeof cell === "number" ? cell : Number.NEGATIVE_INFINITY;
    };
    return rows.toSorted((left, right) => value(right) - value(left));
  }
  return [...rows];
}

const DECADE = 10;
const HALF_DECADE = 5;
const QUARTER_DECADE = 2.5;
const NICE_STEPS = [1, 2, QUARTER_DECADE, HALF_DECADE, DECADE] as const;
/** A nice axis step is about a quarter of the value's order of magnitude. */
const AXIS_DIVISIONS = 4;
const PERCENT_MAX = 100;
/** Breathing room above and below a line, as a share of the values' range. */
const LINE_PAD = 0.12;
/** Bars this close (relative spread) are drawn with their values written on them. */
const NEAR_EQUAL = 0.12;

function niceStep(span: number): number {
  if (span <= 0) return 1;
  const magnitude = DECADE ** Math.floor(Math.log10(span));
  const step = NICE_STEPS.find((candidate) => candidate * magnitude >= span) ?? DECADE;
  return step * magnitude;
}

/** `value` rounded up to a step that reads well on an axis (a quarter of its order of magnitude). */
export function niceCeil(value: number): number {
  if (value <= 0) return 0;
  const step = niceStep(value / AXIS_DIVISIONS);
  return Math.ceil(value / step) * step;
}

export function niceFloor(value: number): number {
  if (value <= 0) return value < 0 ? -niceCeil(-value) : 0;
  const step = niceStep(value / AXIS_DIVISIONS);
  return Math.floor(value / step) * step;
}

export type Domain = { min: number; max: number; labelBars: boolean };

/**
 * The value axis of one side of a chart:
 * - bars always start at zero (a bar's length is its value) and end at a nice number above the
 *   largest, not at 100% for a percent; bars within 12% of each other get their values written on
 *   them, so three nearly equal bars still say their numbers;
 * - lines and areas zoom to their range with some room, so a change of two points is visible; a
 *   percent never leaves 0–100 and a non-negative measure never goes below zero.
 */
export function axisDomain(
  values: readonly number[],
  { bars, type }: { bars: boolean; type: ColumnType },
): Domain {
  const finite = values.filter((value) => Number.isFinite(value));
  if (finite.length === 0) return { min: 0, max: 1, labelBars: false };
  const extent: Extent = {
    low: Math.min(...finite),
    high: Math.max(...finite),
    count: finite.length,
    percent: type === "percent",
  };
  return bars ? barDomain(extent) : lineDomain(extent);
}

/** Ticks at one nice step from end to end; undefined when the ends do not fall on it. */
export function axisTicks({ min, max }: Domain): number[] | undefined {
  const step = niceStep((max - min) / AXIS_DIVISIONS);
  const count = (max - min) / step;
  if (!Number.isInteger(count)) return undefined;
  return Array.from({ length: count + 1 }, (_tick, index) => min + index * step);
}

type Extent = { low: number; high: number; count: number; percent: boolean };

function barDomain({ low, high, count, percent }: Extent): Domain {
  const ceiling = percent ? PERCENT_MAX : Number.POSITIVE_INFINITY;
  const max = Math.min(niceCeil(high), ceiling) || 1;
  const spread = high === 0 ? 0 : (high - low) / high;
  return {
    min: Math.min(0, niceFloor(low)),
    max,
    labelBars: count > 1 && spread < NEAR_EQUAL,
  };
}

function lineDomain({ low, high, percent }: Extent): Domain {
  const ceiling = percent ? PERCENT_MAX : Number.POSITIVE_INFINITY;
  const range = high - low;
  const pad = range === 0 ? Math.max(Math.abs(high) * LINE_PAD, 1) : range * LINE_PAD;
  const floor = low >= 0 ? 0 : Number.NEGATIVE_INFINITY;
  const min = Math.max(niceFloor(low - pad), floor, percent ? 0 : floor);
  const max = Math.min(niceCeil(high + pad), ceiling);
  return { min, max: max > min ? max : min + 1, labelBars: false };
}

export type ChartShape = {
  /** Horizontal bars: many nominal categories or long labels read down a list, not across. */
  horizontal: boolean;
  /** Pixels; a horizontal chart grows with its categories. */
  height: number;
  /** Show every n-th category tick on a vertical chart (1 = all). */
  tickEvery: number;
  /** Width kept for category labels on a horizontal chart. */
  labelWidth: number;
};

const ROW_HEIGHT = 26;
const SERIES_ROW_HEIGHT = 10;
const SIDEWAYS_LONG = 6;
const HORIZONTAL_PADDING = 40;
const LONG_LABEL = 14;
const MANY_CATEGORIES = 12;
const MAX_LABEL_WIDTH = 176;
const CHARACTER_WIDTH = 7;
const MIN_LABEL_WIDTH = 64;
/** Ticks a vertical axis shows comfortably in an answer's width. */
const MAX_TICKS = 12;

/** Too many categories, or names too long, to stand side by side. */
function crowds(count: number, longest: number): boolean {
  return count > MANY_CATEGORIES || (longest > LONG_LABEL && count > SIDEWAYS_LONG);
}

/**
 * The chart's shape for its categories. Bars over many categories, or over long labels (teacher
 * names, stages), turn horizontal and grow a row per category; months stay vertical and thin their
 * ticks so 24 of them never collide.
 */
export function chartShape({
  labels,
  bars,
  time,
  base,
  series = 1,
  lines = false,
  lying,
}: {
  labels: readonly string[];
  bars: boolean;
  time: boolean;
  base: number;
  /** How many series share each category (each needs room on a horizontal row). */
  series?: number;
  /** Whether a line or area is drawn too: such a chart stays vertical, its line reads left to right. */
  lines?: boolean;
  /** Whether bars lie down, when someone asked for one or the other; else the labels decide. */
  lying?: boolean | undefined;
}): ChartShape {
  let longest = 0;
  for (const label of labels) longest = Math.max(longest, label.length);
  // Labels up to two lines wrap under the bars, so only many long ones turn the chart sideways.
  const horizontal = bars && !lines && (lying ?? (!time && crowds(labels.length, longest)));
  if (horizontal)
    return {
      horizontal,
      height: Math.max(
        base,
        labels.length * (ROW_HEIGHT + (series - 1) * SERIES_ROW_HEIGHT) + HORIZONTAL_PADDING,
      ),
      tickEvery: 1,
      labelWidth: Math.min(Math.max(longest * CHARACTER_WIDTH, MIN_LABEL_WIDTH), MAX_LABEL_WIDTH),
    };
  return {
    horizontal,
    height: base,
    tickEvery: Math.max(1, Math.ceil(labels.length / MAX_TICKS)),
    labelWidth: 0,
  };
}

/** Whether a series has nothing to draw: every value missing (a measure not yet recorded). */
export function emptySeries(rows: readonly Row[], column: string): boolean {
  return rows.every((row) => typeof row[column] !== "number");
}

/** A table column with no value in any row (text counts; only null, missing or blank do not). */
export function emptyColumn(rows: readonly Row[], column: string): boolean {
  return rows.every((row) => {
    const cell = row[column];
    return cell === null || cell === undefined || cell === "";
  });
}
