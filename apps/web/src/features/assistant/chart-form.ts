import type { ChartForm } from "@lazuli/api";

import type { DataPart } from "./turn";

export type { ChartForm } from "@lazuli/api";

type ChartPart = Extract<DataPart, { type: "chart" }>;
type FormFields = "form" | "extra" | "split";
/**
 * A chart as it arrives. The server completes the stored ones that predate the forms; a part that
 * still comes with only its two columns, as from a server being replaced, opens as it used to.
 */
export type ChartRequest = Omit<ChartPart, FormFields> & Partial<Pick<ChartPart, FormFields>>;

/** In the order the selector lists them. */
const FORMS: readonly ChartForm[] = [
  "bar",
  "bar-horizontal",
  "stacked",
  "line",
  "area",
  "ring",
  "pie",
];
export const MAX_SERIES = 8;
const MIN_PARTS = 2;
const MAX_PARTS = 8;
/** Two months are a comparison, not a line. */
const MIN_LINE_POINTS = 3;
const WHOLE = 100;
/** Shares rounded at the source still make a whole. */
const ROUNDING = 1;

/** What decides which forms serve a chart. */
export type ChartFacts = {
  time: boolean;
  /** How many stand on the category axis, and whether one of them comes more than once. */
  points: number;
  repeated: boolean;
  /** Whether a split or another measure was asked for, and how many series came of it. */
  divided: boolean;
  series: number;
  percent: boolean;
  /** Each value drawn; null is a cell without a number. */
  values: readonly (number | null)[];
};

export function sumOf(values: readonly (number | null)[]): number {
  let sum = 0;
  for (const value of values) sum += value ?? 0;
  return sum;
}

/** Percentages that already add up to the whole. */
export function makesWhole(values: readonly (number | null)[]): boolean {
  return Math.abs(sumOf(values) - WHOLE) <= ROUNDING;
}

/** Whether the values are the parts of one total: each once, none negative, few enough to tell. */
function partsOfWhole({ divided, repeated, points, values }: ChartFacts): boolean {
  return (
    !divided &&
    !repeated &&
    points >= MIN_PARTS &&
    points <= MAX_PARTS &&
    values.every((value) => value !== null && value >= 0) &&
    sumOf(values) > 0
  );
}

/** Whether the form can be drawn truthfully at all; the server checks the same before sending. */
export function canDraw(form: ChartForm, facts: ChartFacts): boolean {
  if (form === "ring" || form === "pie") return partsOfWhole(facts);
  if (form === "line" || form === "area") return facts.time;
  return form === "stacked" ? facts.divided : true;
}

/** Whether the form also reads well, so it is worth offering to someone who did not ask for it. */
function serves(form: ChartForm, facts: ChartFacts): boolean {
  if (!canDraw(form, facts)) return false;
  switch (form) {
    case "line":
    case "area": {
      return facts.points >= MIN_LINE_POINTS;
    }
    // Shares of different wholes do not add up, nor does a pile of months say how time went.
    case "ring":
    case "pie": {
      return !facts.time && (!facts.percent || makesWhole(facts.values));
    }
    case "stacked": {
      return (
        facts.series > 1 &&
        !facts.percent &&
        facts.values.every((value) => value === null || value >= 0)
      );
    }
    case "bar-horizontal": {
      return !facts.time;
    }
    case "bar": {
      return true;
    }
  }
}

/** The forms offered for a chart. The one the answer came with is always there to return to. */
export function formsFor(facts: ChartFacts, asked: ChartForm): ChartForm[] {
  return FORMS.filter((form) => form === asked || serves(form, facts));
}

/** A chart without a form: a line over time, else bars, lying down when the names need it. */
export function formWithout(facts: ChartFacts, lyingDown: boolean): ChartForm {
  if (facts.time && facts.points >= MIN_LINE_POINTS) return "line";
  return lyingDown ? "bar-horizontal" : "bar";
}
