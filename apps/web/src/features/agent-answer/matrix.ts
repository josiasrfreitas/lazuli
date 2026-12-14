import type { ResultColumn, Row } from "../catalog-blocks/spec";
import { formatCellValue, type Dimension, type Measure, type Result } from "./contract";

export function values(result: Result, dimension: Dimension): readonly string[] {
  return dimension.kind === "time"
    ? dimension.periods
    : [...new Set(result.rows.map((row) => String(row[dimension.name])))];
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
export function matrix(result: Result, panel?: string): Result {
  const axis = result.dimensions[0]!;
  const series = result.dimensions[1];
  const facet = result.dimensions[2];
  const measure = result.measures[0]!;
  const group = panel === undefined || facet ? series : undefined;
  const groups = group ? values(result, group) : [measure.label];
  const measures = groups.map((label, index) => ({ ...measure, name: "v" + index, label }));
  const positions = new Map(groups.map((label, index) => [label, index]));
  const points = new Map<string, Record<string, string | number | null>>();
  for (const label of values(result, axis)) points.set(label, { category: label });
  const last = result.dimensions.at(-1)!;
  for (const row of result.rows) {
    if (panel !== undefined && String(row[last.name]) !== panel) continue;
    const point = points.get(String(row[axis.name]));
    const index = group ? positions.get(String(row[group.name])) : 0;
    if (point) point["v" + index] = amount(row, measure);
  }
  return { dimensions: [{ ...axis, name: "category" }], measures, rows: [...points.values()] };
}

const MAX_BINS = 10;

function bins(
  data: number[],
  measure: Measure,
): { min: number; width: number; rows: { category: string; frequency: number }[] } {
  let min = Infinity;
  let max = -Infinity;
  for (const value of data) {
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  const discrete =
    data.every((value) => Number.isInteger(value)) &&
    measure.unit !== "ratio" &&
    measure.unit !== "money";
  const target = min === max ? 1 : Math.min(MAX_BINS, Math.ceil(Math.sqrt(data.length)));
  const width = discrete ? Math.ceil((max - min + 1) / target) : (max - min) / target;
  const count = discrete ? Math.ceil((max - min + 1) / width) : target;
  const label = (value: number): string =>
    formatCellValue(value, discrete ? "count" : measure.unit);
  function range(index: number): string {
    const start = min + index * width;
    if ((discrete && width === 1) || width === 0) return label(start);
    if (discrete) return label(start) + " – " + label(Math.min(max, start + width - 1));
    return label(start) + (index === count - 1 ? " – " : " a < ") + label(start + width);
  }
  return {
    min,
    width,
    rows: Array.from({ length: count }, (_unused, index) => ({
      category: range(index),
      frequency: 0,
    })),
  };
}
/** Equal width, left closed, with the upper endpoint included in the last bin. */
export function histogram(result: Result): Result {
  const measure = result.measures[0]!;
  const data = result.rows.map((row) => amount(row, measure)).filter((value) => value !== null);
  if (data.length === 0) return { ...result, rows: [] };
  const { min, width, rows } = bins(data, measure);
  for (const value of data) {
    const index = width === 0 ? 0 : Math.min(rows.length - 1, Math.floor((value - min) / width));
    rows[index]!.frequency++;
  }
  return {
    dimensions: [
      { name: "category", label: measure.label, kind: "category", cardinality: rows.length },
    ],
    measures: [{ name: "frequency", unit: "count", label: "Frequência" }],
    rows,
  };
}
