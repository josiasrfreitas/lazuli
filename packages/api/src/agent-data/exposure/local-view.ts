import type { AppliedPeriod, Row } from "../../catalog/definition.js";
import { MAX_GROUPS } from "../../catalog/datasets/receivables.js";
import type { CatalogResult } from "../../catalog/run.js";
import { calculations } from "../query/calculations.js";
import { MODEL_MIN_GROUP_SIZE, modelView, type ResultColumn } from "../../catalog/shape.js";
import { canonical, type FactRequest } from "../query/request.js";
import { dimensions } from "../semantic/dimensions.js";
import { measures, type FactMeasure } from "../semantic/facts/index.js";

function typeOf(unit: FactMeasure["unit"]): ResultColumn["type"] {
  if (unit === "money") return "money";
  return unit === "ratio" ? "percent" : "number";
}
function dimensionType(name: string, local: boolean): ResultColumn["type"] {
  if (name === "mes") return "date";
  return local ? "text" : "category";
}
function columnsFor(input: FactRequest): ResultColumn[] {
  const columns: ResultColumn[] = [];
  for (const name of input.groupBy) {
    const field = dimensions.find((item) => item.name === canonical(name))!;
    columns.push({
      name,
      label: field.label,
      type: dimensionType(name, field.localOnly),
      identifiesPerson: field.localOnly,
    });
    if (field.localOnly)
      columns.push({
        name: name + "_id",
        label: "Identificador de " + field.label,
        type: "text",
        identifiesPerson: true,
      });
  }
  for (const name of input.measures) {
    const field = measures.find((item) => item.name === name)!;
    columns.push({ name, label: field.label, type: typeOf(field.unit), identifiesPerson: false });
  }
  return columns;
}
export function projectFacts(input: FactRequest, all: Row[]): CatalogResult {
  if (all.length > MAX_GROUPS) return { status: "invalid", message: "Consulta indisponível." };
  const item = input.dataset;
  const period: AppliedPeriod = input.period
    ? { kind: "months", ...input.period }
    : { kind: "none" };
  const columns = columnsFor(input);
  const computed = calculations(input);
  if (!computed) return { status: "invalid", message: "Consulta indisponível." };
  const metrics = input.measures.map((name) => measures.find((metric) => metric.name === name)!);
  const analysis = {
    cuts: input.filters.map((filter) => (filter.column === "situacao" ? filter.value : "pagador")),
    ...(input.relationship ? { relationship: true } : {}),
    ...(input.form ? { form: input.form } : {}),
    dimensions: input.groupBy.map((name) => {
      const { kind, label } = dimensions.find((axis) => axis.name === canonical(name))!;
      return { name, kind, label };
    }),
    measures: metrics.map(({ name, label, unit, description }) => ({
      name,
      label,
      unit,
      description,
    })),
    formulas: computed.columns.map(({ as, formula, unit }) => ({
      name: as,
      formula,
      unit: displayUnit(unit),
    })),
  };
  for (const field of analysis.formulas)
    columns.push({
      name: field.name,
      label: field.formula,
      type: typeOf(field.unit),
      identifiesPerson: false,
    });
  const rows = all
    .slice(0, input.limit)
    .map((row) => Object.fromEntries(columns.map(({ name }) => [name, row[name] ?? null])));
  const safe = canExpose(input, all);
  const model = modelView({
    item,
    period,
    columns: columns.filter(
      (column) =>
        !column.identifiesPerson && !analysis.formulas.some((entry) => entry.name === column.name),
    ),
    rows: safe ? all : [],
    limit: input.limit,
    groupSizeMeasure: "_size",
    aggregated: safe,
  });
  return { status: "ok", item, period, columns, rows, model, analysis };
}

function canExpose(input: FactRequest, all: Row[]): boolean {
  // Windows can include suppressed groups. Keep them and all private axes local.
  return (
    input.filters.length === 0 &&
    !input.period &&
    !input.expressions &&
    !input.measures.includes("parcela.ticket") &&
    (input.groupBy.length === 0 ||
      input.measures.every(
        (name) => measures.find((metric) => metric.name === name)?.aggregation !== "count_distinct",
      )) &&
    input.groupBy.every((name) => name === "mes") &&
    all.length > 0 &&
    all.every(
      (row) =>
        typeof row._size === "number" &&
        Number.isSafeInteger(row._size) &&
        row._size >= MODEL_MIN_GROUP_SIZE,
    )
  );
}
function displayUnit(
  unit: FactMeasure["unit"] | "money_per_person" | "scalar",
): FactMeasure["unit"] {
  if (unit === "money_per_person") return "money";
  return unit === "scalar" ? "count" : unit;
}
