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
export function categoryOrder(
  values: readonly CellValue[],
  { bars, series }: { bars: boolean; series: number },
): CategoryOrder {
  const labels = values.filter((value): value is string => typeof value === "string");
  if (labels.length === 0) return "as-given";
  if (labels.every((label) => MONTH.test(label))) return "time";
  const informed = labels.filter((label) => !NOT_INFORMED.test(label));
  if (informed.length > 1 && informed.every((label) => rangeRank(label) !== null)) return "range";
  const templates = new Set(informed.map((label) => template(label)));
  if (informed.length > 1 && templates.size === 1 && [...templates][0]?.includes("#"))
    return "numbered";
  if (bars && series === 1 && labels.length > 3 && alphabetical(labels)) return "ranked";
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

const NICE_STEPS = [1, 2, 2.5, 5, 10] as const;
const PERCENT_MAX = 100;
/** Breathing room above and below a line, as a share of the values' range. */
const LINE_PAD = 0.12;
/** Bars this close (relative spread) are drawn with their values written on them. */
const NEAR_EQUAL = 0.12;

function niceStep(span: number): number {
  if (span <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(span));
  const step = NICE_STEPS.find((candidate) => candidate * magnitude >= span) ?? 10;
  return step * magnitude;
}

/** `value` rounded up to a step that reads well on an axis (a quarter of its order of magnitude). */
export function niceCeil(value: number): number {
  if (value <= 0) return 0;
  const step = niceStep(value / 4);
  return Math.ceil(value / step) * step;
}

export function niceFloor(value: number): number {
  if (value <= 0) return value < 0 ? -niceCeil(-value) : 0;
  const step = niceStep(value / 4);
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
  const low = Math.min(...finite);
  const high = Math.max(...finite);
  const ceiling = type === "percent" ? PERCENT_MAX : Number.POSITIVE_INFINITY;
  if (bars) {
    const max = Math.min(niceCeil(high), ceiling) || 1;
    const spread = high === 0 ? 0 : (high - low) / high;
    return {
      min: Math.min(0, niceFloor(low)),
      max,
      labelBars: finite.length > 1 && spread < NEAR_EQUAL,
    };
  }
  const range = high - low;
  const pad = range === 0 ? Math.max(Math.abs(high) * LINE_PAD, 1) : range * LINE_PAD;
  const floor = low >= 0 ? 0 : Number.NEGATIVE_INFINITY;
  const min = Math.max(niceFloor(low - pad), floor, type === "percent" ? 0 : floor);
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
const HORIZONTAL_PADDING = 40;
const LONG_LABEL = 14;
const MANY_CATEGORIES = 12;
const MAX_LABEL_WIDTH = 176;
const CHARACTER_WIDTH = 7;
const MIN_LABEL_WIDTH = 64;
/** Ticks a vertical axis shows comfortably in an answer's width. */
const MAX_TICKS = 12;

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
}: {
  labels: readonly string[];
  bars: boolean;
  time: boolean;
  base: number;
}): ChartShape {
  const longest = labels.reduce((length, label) => Math.max(length, label.length), 0);
  const horizontal =
    bars &&
    !time &&
    (labels.length > MANY_CATEGORIES || (longest > LONG_LABEL && labels.length > 3));
  if (horizontal)
    return {
      horizontal,
      height: Math.max(base, labels.length * ROW_HEIGHT + HORIZONTAL_PADDING),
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
