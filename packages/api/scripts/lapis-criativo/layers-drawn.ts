import type { Key } from "./layers-axis.js";
import type { LayeredChart } from "./layers-schema.js";
import type { Kind } from "./layers-units.js";

/* What the screen draws of a checked chart: places, values and words, nothing left to look up. */

/**
 * Why a place on the axis is empty: nobody recorded it, nobody read that far, or the calculation
 * has nothing to say there, as the first months of a moving average.
 */
export type Absence = "unrecorded" | "unread" | "blank";
export type Point = {
  x: Key;
  y: number | null;
  /** The month the value is really from, when the layer was shifted. */
  from?: string;
  absent?: Absence;
  strong?: true;
  label?: string;
};
export type Origin = { subject: string; from: string | null; to: string | null; filters: string[] };
type Drawn = { name: string; origins: Origin[] };
export type DrawnSeries = Drawn & {
  mark: "bar" | "line" | "area" | "point";
  stack: boolean;
  shifted: boolean;
  points: Point[];
};
export type DrawnBand = Drawn & {
  mark: "band";
  shifted: boolean;
  points: { x: Key; low: number | null; high: number | null; from?: string }[];
};
export type DrawnLevel = Drawn & { mark: "rule" | "goal"; value: number };
export type DrawnLayer = DrawnSeries | DrawnBand | DrawnLevel;
export type DrawnPanel = {
  title: string | null;
  kind: Kind;
  unit: string;
  layers: DrawnLayer[];
  /** On a numeric x nothing else says what each axis measures. */
  names?: { across: string; up: string };
};
export type DrawnChart = Pick<LayeredChart, "title" | "width" | "axis"> & {
  /** Every place on the x, with the words for it. */
  places: { key: Key; label: string; partial?: true }[];
  panels: DrawnPanel[];
  /** The month under way, when an index leaves it out: half a month would read as a fall. */
  leftOut?: string;
  /** The month under way, when a mean is taken without it. */
  meanWithout?: string;
  /** How many layers were refused. */
  dropped: number;
};
