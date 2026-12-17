import { units } from "../../src/assistant/calculation/units.js";
import type { Result } from "../../src/assistant/result.js";

/** What a panel measures. Two layers share a panel only when this is the same. */
export type Kind = "money" | "percent" | "index" | "number" | "points" | "time";
export type Measure = {
  kind: Kind;
  /** Tells minutes from days, which are both time. */
  unit: string;
  factor: number;
};

const CENT = 0.01;
const PERCENT = 100;
const known: Readonly<Record<string, Measure>> = {
  reais: { kind: "money", unit: "reais", factor: 1 },
  centavos: { kind: "money", unit: "reais", factor: CENT },
  "%": { kind: "percent", unit: "%", factor: 1 },
  percent: { kind: "percent", unit: "%", factor: 1 },
  ratio: { kind: "percent", unit: "%", factor: PERCENT },
  points: { kind: "points", unit: "points", factor: 1 },
  minutes: { kind: "time", unit: "minutes", factor: 1 },
  hours: { kind: "time", unit: "hours", factor: 1 },
  days: { kind: "time", unit: "days", factor: 1 },
};
const plain: Measure = { kind: "number", unit: "number", factor: 1 };

/**
 * A calculation keeps the unit of money by the column's name; here the name also says a percent and
 * an index, which it has no unit for. People, seats and counts share one scale, and a count made by
 * a calculation carries no unit at all.
 */
export function measureOf(result: Result, column: string): Measure {
  if (/_pct$/iu.test(column)) return known["%"]!;
  if (/_indice$/iu.test(column)) return { kind: "index", unit: "index", factor: 1 };
  const unit = units(result.columns).get(column);
  return (unit && Object.hasOwn(known, unit) ? known[unit] : undefined) ?? plain;
}
