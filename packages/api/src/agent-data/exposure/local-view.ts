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
      ...(["grupo", "urgencia", "idade_faixa"].includes(name) ? { controlled: true as const } : {}),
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
export function projectFacts(
  input: FactRequest & { unavailable?: string[] | undefined },
  all: Row[],
): CatalogResult {
  if (all.length > MAX_GROUPS) return { status: "invalid", message: "Consulta indisponível." };
  const { unavailable = [] } = input;
  const item = input.dataset;
  const period: AppliedPeriod = input.period
    ? { kind: "months", ...input.period }
    : { kind: "none" };
  const columns = columnsFor(input);
  const computed = calculations(input);
  if (!computed) return { status: "invalid", message: "Consulta indisponível." };
  const metrics = input.measures.map((name) => measures.find((metric) => metric.name === name)!);
  const analysis = {
    ...(input.form ? { form: input.form } : {}),
    dimensions: input.groupBy.map((name) => {
      const { kind, label } = dimensions.find((axis) => axis.name === canonical(name))!;
      return { name, kind, label };
    }),
    measures: metrics.map(({ name, label, unit, description }) => ({
      name,
      label,
      unit,
      description:
        unavailable.length > 0
          ? description + ". Filas indisponíveis: " + unavailable.join(", ")
          : description,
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
  const model = projectModel({ input, period, item, columns, all, formulas: analysis.formulas });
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

function projectModel({
  input,
  period,
  item,
  columns,
  all,
  formulas,
}: {
  input: FactRequest & { unavailable?: string[] | undefined };
  period: AppliedPeriod;
  item: string;
  columns: ResultColumn[];
  all: Row[];
  formulas: { name: string }[];
}): ReturnType<typeof modelView> {
  const pending = input.measures.some((name) => name.startsWith("pendencia."));
  const safe = pending
    ? !input.expressions &&
      input.groupBy.every((name) => ["grupo", "urgencia", "idade_faixa"].includes(name))
    : canExpose(input, all);
  const visible = pending
    ? all.filter((row) => typeof row._size === "number" && row._size >= MODEL_MIN_GROUP_SIZE)
    : all;
  const model = modelView({
    item,
    period,
    columns: columns.filter(
      (column) =>
        (!pending || column.name !== "pendencia.dias_abertos") &&
        !column.identifiesPerson &&
        !formulas.some((entry) => entry.name === column.name),
    ),
    rows: safe ? visible : [],
    limit: input.limit,
    groupSizeMeasure: "_size",
    aggregated: safe,
  });
  if (input.unavailable && input.unavailable.length > 0) model.unavailable = input.unavailable;
  return model;
}
