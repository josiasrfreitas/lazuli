import type { ChartForm } from "@lazuli/api";

import type { DataPart } from "./turn";

export type { ChartForm } from "@lazuli/api";

type ChartPart = Extract<DataPart, { type: "chart" }>;
type Optional = "form" | "extra" | "split" | "width" | "style";
/**
 * A chart as it arrives. The server completes the stored ones that predate these fields; a part
 * that still comes with only its two columns, as from a server being replaced, opens as it used to.
 */
export type ChartRequest = Omit<ChartPart, Optional> & Partial<Pick<ChartPart, Optional>>;

/** Bars that lie down, each name at the side of its own. */
export const LYING_DOWN = "bar-horizontal" satisfies ChartForm;

/** In the order the selector lists them. */
const FORMS: readonly ChartForm[] = [
  "bar",
  LYING_DOWN,
  "stacked",
  "stacked-100",
  "line",
  "area",
  "combo",
  "ring",
  "pie",
  "heatmap",
];
/** More than these colors are not told apart; only a heat map, which needs none, holds more. */
const MAX_SERIES = 8;
const MAX_CELLS = 24;
const MIN_PARTS = 2;
const MAX_PARTS = 8;
/** Two months are a comparison, not a line. */
const MIN_LINE_POINTS = 3;

/** What decides which forms serve a chart. */
export type ChartFacts = {
  time: boolean;
  /** How many stand on the category axis, and whether one of them comes more than once. */
  points: number;
  repeated: boolean;
  /** Whether a split or another measure was asked for, and how many series came of it. */
  divided: boolean;
  /** Whether the series are the values of one column, and not measures that may overlap. */
  split: boolean;
  series: number;
  percent: boolean;
  /** Whether the values can be parts of one total; percentages of different wholes cannot. */
  oneWhole: boolean;
  /** Each value drawn; null is a cell without a number. */
  values: readonly (number | null)[];
  /** The sum of each point's series. */
  wholes: readonly (number | null)[];
};

function sumOf(values: readonly (number | null)[]): number {
  let sum = 0;
  for (const value of values) sum += value ?? 0;
  return sum;
}

function neverNegative({ values }: ChartFacts): boolean {
  return values.every((value) => value === null || value >= 0);
}

/** Whether the values are the parts of one total: each once, none negative, few enough to tell. */
function partsOfWhole(facts: ChartFacts): boolean {
  const { divided, repeated, points, values, oneWhole } = facts;
  return (
    oneWhole &&
    !divided &&
    !repeated &&
    points >= MIN_PARTS &&
    points <= MAX_PARTS &&
    !values.includes(null) &&
    neverNegative(facts) &&
    sumOf(values) > 0
  );
}

export function isRound(form: ChartForm): boolean {
  return form === "ring" || form === "pie";
}

export function isPiled(form: ChartForm): boolean {
  return form === "stacked" || form === "stacked-100";
}

export function isTimeline(form: ChartForm): boolean {
  return form === "line" || form === "area";
}

/** Whether each point has a whole that its series can be shares of. */
function sharesOfEach(facts: ChartFacts): boolean {
  return (
    facts.divided &&
    neverNegative(facts) &&
    facts.wholes.every((whole) => whole !== null && whole > 0)
  );
}

/** Whether the form can be drawn truthfully at all; the server checks the same before sending. */
export function canDraw(form: ChartForm, facts: ChartFacts): boolean {
  if (facts.values.every((value) => value === null)) return false;
  if (form === "heatmap") return facts.split && facts.points <= MAX_CELLS;
  if (facts.series > MAX_SERIES) return false;
  if (isRound(form)) return partsOfWhole(facts);
  if (isTimeline(form)) return facts.time && !facts.repeated;
  if (form === "combo") return !facts.split && facts.series === 2;
  if (form === "stacked-100") return sharesOfEach(facts);
  return form === "stacked" ? facts.divided : true;
}

/** Whether the form also reads well, so it is worth offering to someone who did not ask for it. */
function serves(form: ChartForm, facts: ChartFacts): boolean {
  if (!canDraw(form, facts)) return false;
  // A pile of months does not say how time went.
  if (isRound(form)) return !facts.time;
  if (isTimeline(form)) return facts.points >= MIN_LINE_POINTS;
  // Two measures may count the same thing twice: every seat, and the occupied ones among them.
  if (isPiled(form))
    return facts.split && facts.series > 1 && !facts.percent && neverNegative(facts);
  if (form === "heatmap") return facts.series > 1 && facts.points > 1;
  if (form === "combo") return facts.time;
  return form !== LYING_DOWN || !facts.time;
}

/** The forms offered for a chart. The one the answer came with is always there to return to. */
export function formsFor(facts: ChartFacts, asked: ChartForm): ChartForm[] {
  return FORMS.filter((form) => form === asked || serves(form, facts));
}

/** A chart without a form: a line over time, else bars, lying down when the names need it. */
export function formWithout(facts: ChartFacts, lyingDown: boolean): ChartForm {
  if (canDraw("line", facts) && facts.points >= MIN_LINE_POINTS) return "line";
  return lyingDown ? LYING_DOWN : "bar";
}
