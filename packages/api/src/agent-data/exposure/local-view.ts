import type { PendingSnapshot } from "../../dashboard/index.js";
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
export function projectFacts(input: Projection, all: Row[]): CatalogResult {
  if (all.length > MAX_GROUPS) return { status: "invalid", message: "Consulta indisponível." };
  const coverage = queueCoverage(input, all);
  const item = input.dataset;
  const period: AppliedPeriod = input.period
    ? { kind: "months", ...input.period }
    : { kind: "none" };
  const columns = columnsFor(input);
  const computed = calculations(input);
  if (!computed) return { status: "invalid", message: "Consulta indisponível." };
  const metrics = input.measures.map((name) => measures.find((metric) => metric.name === name)!);
  const analysis = {
    cuts: input.filters.map((filter) => {
      if (filter.column === "pagador") return "pagador";
      if (filter.column === "dias_abertos") return "Mais de " + filter.value + " dias em aberto";
      if (filter.column === "vencimento_mes") return "Vencimento em " + filter.value;
      return filter.value;
    }),
    ...(input.relationship ? { relationship: true } : {}),
    truncated: all.length > input.limit,
    ...(coverage ? { coverage } : {}),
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
  input: Projection;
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
  if (input.pending && input.pending.unavailable.length > 0)
    model.unavailable = input.pending.unavailable;
  return model;
}

type Projection = FactRequest & { pending?: PendingSnapshot | undefined };
function queueCoverage(
  { pending, limit, measures }: Projection,
  all: Row[],
): Omit<PendingSnapshot, "rows"> | undefined {
  if (!pending) return;
  const { restricted, unavailable, rows } = pending;
  const filtered = new Set(pending.filtered);
  const included = visiblePositions(all.slice(0, limit));
  for (const [index, item] of rows.entries()) {
    if (
      !included.has(index) ||
      (measures.includes("pendencia.dias_abertos") && item.days === null) ||
      (measures.includes("pendencia.alunos_afetados") && !item.student_id)
    )
      filtered.add(item.grupo);
  }
  if (filtered.size + restricted.length + unavailable.length === 0) return;
  return { unavailable, restricted, filtered: [...filtered] };
}

function visiblePositions(rows: Row[]): Set<number> {
  const included = new Set<number>();
  for (const row of rows) {
    if (typeof row._positions === "string")
      for (const position of row._positions.split(",")) included.add(Number(position));
  }
  return included;
}
