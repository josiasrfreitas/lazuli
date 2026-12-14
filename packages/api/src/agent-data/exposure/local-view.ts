import type { AppliedPeriod, Row } from "../../catalog/definition.js";
import { MAX_GROUPS } from "../../catalog/datasets/receivables.js";
import type { CatalogResult } from "../../catalog/run.js";
import { modelView, type ResultColumn } from "../../catalog/shape.js";
import { canonical, type FactRequest } from "../query/request.js";
import { selectedFacts } from "../query/plan.js";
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
  const dimensions = selectedFacts(input)[0]!.dimensions;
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
  const rows = all
    .slice(0, input.limit)
    .map((row) => Object.fromEntries(columns.map(({ name }) => [name, row[name] ?? null])));
  const model = modelView({
    item,
    period,
    columns: columns.filter((column) => !column.identifiesPerson),
    rows: [],
    aggregated: false,
  });
  return { status: "ok", item, period, columns, rows, model };
}
