import type { ResultColumn, Row } from "../catalog-blocks/spec";
import { formatCellValue, type Dimension, type Measure, type Result } from "./contract";

export type Category = string | number | null;
export function categoryLabel(value: Category | undefined): string {
  return value === null || value === undefined ? "Sem valor" : String(value);
}
function keyOf(row: Row, dimension: Dimension): Category {
  return row[dimension.name] ?? null;
}
export function values(result: Result, dimension: Dimension): readonly Category[] {
  return dimension.kind === "time"
    ? dimension.periods
    : [...new Set(result.rows.map((row) => keyOf(row, dimension)))];
}
export function column(field: Dimension | Measure): ResultColumn {
  return {
    name: field.name,
    label: field.label,
    identifiesPerson: false,
    type: columnType(field),
  };
}
function columnType(field: Dimension | Measure): ResultColumn["type"] {
  if ("kind" in field) return field.kind === "time" ? "date" : "category";
  if (field.unit === "money") return "money";
  return field.unit === "ratio" ? "percent" : "number";
}
export function amount(row: Row, measure: Measure): number | null {
  const value = row[measure.name];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Use synthetic series keys so category labels cannot collide with property names. */
export function matrix(result: Result, panel?: Category): Result {
  const axis = result.dimensions[0]!;
  const series = result.dimensions[1];
  const facet = result.dimensions[2];
  const measure = result.measures[0]!;
  const group = panel === undefined || facet ? series : undefined;
  const groups = group ? values(result, group) : [measure.label];
  const measures = groups.map((label, index) => ({
    ...measure,
    name: "v" + index,
    label: categoryLabel(label),
  }));
  const positions = new Map(groups.map((label, index) => [label, index]));
  const points = new Map<Category, Record<string, string | number | null>>();
  for (const label of values(result, axis)) points.set(label, { category: categoryLabel(label) });
  const last = result.dimensions.at(-1)!;
  for (const row of result.rows) {
    if (panel !== undefined && keyOf(row, last) !== panel) continue;
    const point = points.get(keyOf(row, axis));
    const index = group ? positions.get(keyOf(row, group)) : 0;
    if (point) point["v" + index] = amount(row, measure);
  }
  return { dimensions: [{ ...axis, name: "category" }], measures, rows: [...points.values()] };
}

const MAX_BINS = 10;
const CENTS = 100;

function bounds(data: number[]): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const value of data) {
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return { min, max };
}

function binLabels(measure: Measure, discrete: boolean): (value: number) => string {
  if (measure.unit === "money") return (value) => formatCellValue(value / CENTS, "money");
  if (discrete) return (value) => formatCellValue(value, "count");
  const number = new Intl.NumberFormat("pt-BR", {
    style: measure.unit === "ratio" ? "percent" : "decimal",
    maximumSignificantDigits: 17,
  });
  return (value) => number.format(value);
}

type Bin = { category: string; frequency: number; lower: number };
function bins(data: number[], measure: Measure): Bin[] {
  const { min, max } = bounds(data);
  const money = measure.unit === "money";
  const discrete =
    !money && measure.unit !== "ratio" && data.every((value) => Number.isInteger(value));
  const target = Math.min(MAX_BINS, Math.ceil(Math.sqrt(data.length)));
  const label = binLabels(measure, discrete);
  if (min === max) return [{ category: label(min), lower: min, frequency: 0 }];
  const step = discrete ? Math.ceil((max - min + 1) / target) : (max - min) / target;
  const width = money ? Math.ceil(step) : step;
  const count = money || discrete ? Math.ceil((max - min + Number(discrete)) / width) : target;
  return Array.from({ length: count }, (_unused, index) => {
    const lower = min + index * width;
    const last = index === count - 1;
    const upper = last ? max : min + (index + 1) * width - Number(discrete);
    const separator = last || discrete ? " – " : " a < ";
    const category = lower === upper ? label(lower) : label(lower) + separator + label(upper);
    return { category, lower, frequency: 0 };
  });
}
/** Classify against the exact displayed lower bounds. Money stays in cents until formatting. */
export function histogram(result: Result): Result {
  const measure = result.measures[0]!;
  const data: number[] = [];
  for (const row of result.rows) {
    const value = amount(row, measure);
    if (value !== null) data.push(measure.unit === "money" ? Math.round(value * CENTS) : value);
  }
  if (data.length === 0) return { ...result, rows: [] };
  const ranges = bins(data, measure);
  for (const value of data) {
    const range = ranges.findLast((bin) => value >= bin.lower)!;
    range.frequency++;
  }
  const rows = ranges.map(({ category, frequency }) => ({ category, frequency }));
  return {
    dimensions: [
      { name: "category", label: measure.label, kind: "category", cardinality: rows.length },
    ],
    measures: [{ name: "frequency", unit: "count", label: "Frequência" }],
    rows,
  };
}
