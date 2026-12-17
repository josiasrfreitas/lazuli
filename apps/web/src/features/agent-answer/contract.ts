import { MAX_PANELS } from "../catalog-blocks/chart-rows";
export type Unit = "money" | "people" | "lessons" | "count" | "ratio";
type Field = { name: string; label: string };
export type Measure = Field & {
  note?: string;
  unit: Unit;
  aggregation?: "sum" | "average" | "median" | "distinct" | "count";
  /** Only a declared sum across this named dimension can be stacked. */
  additiveAcross?: string;
};
export type Dimension = Field & { cardinality: number } &
  // Complete chronological domain, including periods absent from the local rows.
  (
    | { kind: "time"; periods: readonly string[] }
    | { kind: "category"; role?: "stage" | "cohort" | "period" }
    | { kind: "entity" }
  );
export type Shape = { dimensions: readonly Dimension[]; measures: readonly Measure[] };
/** Rows are unique per dimension tuple. Stage and cohort axes follow input order.
 * Money is in reais and ratios are fractions. Missing observations are null. */
export type Result = Shape & {
  rows: readonly Record<string, string | number | null>[];
  comparison?: { label: string; value: number };
};
export type Form =
  | "number"
  | "bars"
  | "grouped"
  | "stacked"
  | "line"
  | "multiples"
  | "table"
  | "pivot"
  | "scatter"
  | "histogram"
  | "funnel"
  | "cohort";

const MAX_SERIES = 4; // Distinct colours in BlockChart.

function oneAxis(axis: Dimension): Form[] {
  if (axis.kind === "time") return ["line"];
  const forms: Form[] = [];
  if (axis.kind === "category") {
    if (axis.role === "stage") forms.push("funnel");
    forms.push("bars");
  }
  if (axis.cardinality > 1) forms.push("histogram");
  return forms;
}
function canStack(measure: Measure, group: Dimension): boolean {
  return (
    measure.unit !== "ratio" &&
    measure.aggregation === "sum" &&
    measure.additiveAcross === group.name
  );
}
function twoAxes(shape: Shape): Form[] {
  const [axis, group] = shape.dimensions;
  const forms: Form[] = [];
  if (axis?.kind === "category" && group?.kind === "category") {
    const ratio = shape.measures[0]!.unit === "ratio";
    if (axis.role === "cohort" && group.role === "period" && ratio) forms.push("cohort");
    if (group.cardinality <= MAX_SERIES) {
      forms.push("grouped");
      if (canStack(shape.measures[0]!, group)) forms.push("stacked");
    }
  }
  return forms;
}
const FACET_AXES = 3;
function panels(dimensions: readonly Dimension[]): boolean {
  const [axis, group] = dimensions;
  const facet = dimensions.at(-1);
  if (axis?.kind === "entity" || facet?.kind !== "category" || facet.cardinality > MAX_PANELS)
    return false;
  return (
    dimensions.length === 2 ||
    (dimensions.length === FACET_AXES &&
      group?.kind === "category" &&
      group.cardinality <= MAX_SERIES)
  );
}
export function validForms(shape: Shape): Form[] {
  const { dimensions, measures } = shape;
  const [axis] = dimensions;
  if (measures.length === 2 && dimensions.length === 1 && axis!.kind !== "time")
    return ["scatter", "table"];
  if (measures.length !== 1) return ["table"];
  if (!axis) return ["number", "table"];
  if (dimensions.length === 1) return [...oneAxis(axis), "table"];
  const forms = dimensions.length === 2 ? twoAxes(shape) : [];
  if (panels(dimensions)) forms.push("multiples");
  if (dimensions.length === 2) forms.push("pivot");
  return [...forms, "table"];
}
const compact = new Intl.NumberFormat("pt-BR", {
  notation: "compact",
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 1,
  minimumFractionDigits: 0,
});
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const percentage = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });
const decimal = new Intl.NumberFormat("pt-BR");
export function formatMeasure(value: number | null, unit: Unit): string {
  if (value === null || !Number.isFinite(value)) return "—";
  if (unit === "money") return compact.format(value);
  if (unit === "ratio") return percentage.format(value);
  const one = Math.abs(value) === 1;

  const formatted = decimal.format(value);
  if (unit === "people") return formatted + (one ? " pessoa" : " pessoas");
  if (unit === "lessons") return formatted + (one ? " aula" : " aulas");
  return formatted;
}
export function formatCellValue(value: number, unit: Unit): string {
  return unit === "money" ? currency.format(value) : formatMeasure(value, unit);
}
