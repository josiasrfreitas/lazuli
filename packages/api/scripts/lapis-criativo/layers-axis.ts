import type { Cell, Result } from "../../src/assistant/result.js";
import type { LayeredChart } from "./layers-schema.js";

export type Axis = LayeredChart["axis"];
export type Key = string | number;

const MONTHS = 12;
const MONTH_WIDTH = 7;
const DAY_WIDTH = 10;
const DAY_IN_MS = 86_400_000;
export const MAX_KEYS = 120;
const month = /^\d{4}-(?:0[1-9]|1[0-2])$/u;
const day = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/u;

/** The x of a row as this axis counts it, or null when it is another kind of thing. */
export function keyOf(value: Cell | undefined, axis: Axis): Key | null {
  if (axis === "number") return typeof value === "number" && Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value === "") return null;
  if (axis === "month") return month.test(value) ? value : null;
  if (axis === "day") return day.test(value) ? value : null;
  return value;
}

export function shiftMonth(value: string, months: number): string {
  const [year = 0, number = 1] = value.split("-").map(Number);
  const index = year * MONTHS + number - 1 + months;
  const at = String((index % MONTHS) + 1).padStart(2, "0");
  return `${String(Math.floor(index / MONTHS)).padStart(4, "0")}-${at}`;
}
export function monthsBetween(start: string, end: string): number {
  const count = (value: string): number => {
    const [year = 0, number = 0] = value.split("-").map(Number);
    return year * MONTHS + number;
  };
  return count(end) - count(start);
}
function nextDay(value: string): string {
  return new Date(Date.parse(value) + DAY_IN_MS).toISOString().slice(0, DAY_WIDTH);
}

/** Every place on the axis, in order. A month nobody recorded keeps its place, empty. */
export function axisKeys(found: readonly Key[], axis: Axis): Key[] {
  const distinct = [...new Set(found)];
  if (axis === "category") return distinct;
  if (axis === "number") return distinct.toSorted((left, right) => Number(left) - Number(right));
  const ordered = distinct.map(String).toSorted();
  const last = ordered.at(-1);
  const keys: string[] = [];
  const next = (key: string): string => (axis === "month" ? shiftMonth(key, 1) : nextDay(key));
  // One past the limit is enough for the caller to refuse it.
  for (let key = ordered[0]; key && last && key <= last && keys.length <= MAX_KEYS; key = next(key))
    keys.push(key);
  return keys;
}

export type Bounds = { from: string | null; to: string | null };
/** The period each read behind a result asked for. */
export function periodsOf({ coverage, filters }: Result): Bounds[] {
  const reads = coverage?.map((read) => read.filters) ?? [filters];
  return reads.map(({ de, ate }) => ({
    from: typeof de === "string" ? de : null,
    to: typeof ate === "string" ? ate : null,
  }));
}

/** Whether any read behind the result reached that month or day: what it missed is not "none". */
export function wasRead(key: string, periods: readonly Bounds[]): boolean {
  const width = key.length === MONTH_WIDTH ? MONTH_WIDTH : DAY_WIDTH;
  return periods.some(
    ({ from, to }) => (!from || key >= from.slice(0, width)) && (!to || key <= to.slice(0, width)),
  );
}
