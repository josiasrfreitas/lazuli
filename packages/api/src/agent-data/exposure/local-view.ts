import { isDay } from "../semantic/period.js";
import { residualLabels } from "../semantic/class-attributes.js";
import { rejection } from "../../catalog/rejection.js";
import { pendingLabels, type PendingSnapshot } from "../../dashboard/index.js";
import { modelClassRows } from "../../catalog/class-labels.js";
import type { AppliedPeriod, Row } from "../../catalog/definition.js";
import { MAX_GROUPS } from "../../catalog/datasets/receivables.js";
import type { CatalogResult } from "../../catalog/run.js";
import type { functions } from "../query/expressions/index.js";
import { calculations } from "../query/calculations.js";
import { modelView, type ResultColumn } from "../../catalog/shape.js";
import { canonical, type FactRequest } from "../query/request.js";
import { dimensions, currentAge, waiting } from "../semantic/dimensions.js";
import { measures, type FactMeasure } from "../semantic/facts/index.js";

function typeOf(unit: FactMeasure["unit"]): ResultColumn["type"] {
  if (unit === "money") return "money";
  return unit === "ratio" ? "percent" : "number";
}
function dimensionType(name: string, local: boolean): ResultColumn["type"] {
  if (name === "mes" || name === "semana") return "date";
  return local ? "text" : "category";
}
function axisLabel(input: FactRequest, name: FactRequest["groupBy"][number]): string {
  const axis = canonical(name);
  const source = input.measures[0]!.split(".")[0];
  if (axis === "estagio") {
    if (source === "interessado") return "Estágio solicitado";
    if (source === "material") return "Estágio do próximo livro";
    if (source === "pendencia") return "Estágio da pendência ou do aluno";
  }
  if (axis === "situacao" && source === "interessado") return waiting.label;
  if (axis === "faixa_etaria" && (source === "interessado" || source === "aluno"))
    return currentAge.label;
  return dimensions.find((item) => item.name === axis)!.label;
}
function metricLabel(input: FactRequest, metric: FactMeasure): string {
  if (input.filters.some((filter) => filter.column === "situacao" && filter.value === "OVERDUE")) {
    if (metric.name === "parcela.parcelas") return "Parcelas em atraso";
    if (metric.name === "parcela.pagadores") return "Pagadores distintos com parcelas em atraso";
  }
  if (
    metric.name === "pendencia.total" &&
    input.filters.some(
      (filter) => filter.column === "grupo" && filter.value === pendingLabels.overdue,
    )
  )
    return "Pendências de atraso por contrato";
  return metric.label;
}
function redundantCut(input: FactRequest, filter: FactRequest["filters"][number]): boolean {
  if (input.measures.length !== 1) return false;
  if (filter.column === "grupo" && filter.value === pendingLabels.overdue)
    return input.measures[0] === "pendencia.total";
  return (
    filter.column === "situacao" &&
    filter.value === "OVERDUE" &&
    ["parcela.parcelas", "parcela.pagadores"].includes(input.measures[0]!)
  );
}
function columnsFor(input: FactRequest): ResultColumn[] {
  const columns: ResultColumn[] = [];
  for (const name of input.groupBy) {
    const field = dimensions.find((item) => item.name === canonical(name))!;
    columns.push({
      name,
      label: axisLabel(input, name),
      type: dimensionType(name, field.localOnly),
      identifiesPerson: field.localOnly,
      ...(!field.localOnly && name !== "mes" ? { controlled: true as const } : {}),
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
    columns.push({
      name,
      label: metricLabel(input, field),
      type: typeOf(field.unit),
      identifiesPerson: false,
    });
  }
  return columns;
}
function appliedPeriod(period: Projection["period"]): AppliedPeriod {
  if (!period) return { kind: "none" };
  if (isDay(period.from)) {
    const name = [period.from, period.to]
      .map((day) => day.split("-").toReversed().join("/"))
      .join(" a ");
    return { kind: "semester", name, start: period.from, end: period.to };
  }
  return { kind: "months", ...period };
}
const labels = new Intl.Collator("pt-BR", { numeric: true });

function localOrder(input: FactRequest, rows: Row[]): Row[] {
  if (input.sort || input.groupBy.length === 0) return rows;
  const time = input.groupBy.filter((name) =>
    dimensions.some((field) => field.name === canonical(name) && field.kind === "time"),
  );
  const axes = [...time, ...input.groupBy.filter((name) => !time.includes(name))].map((axis) => ({
    axis,
    residuals: residualLabels.get(canonical(axis)) ?? [],
  }));
  return rows.toSorted((first, second) => {
    for (const { axis, residuals } of axes) {
      const left = String(first[axis] ?? "");
      const right = String(second[axis] ?? "");
      const residual = Number(residuals.includes(left)) - Number(residuals.includes(right));
      const order = residual || labels.compare(left, right);
      if (order) return order;
    }
    return 0;
  });
}

export const formulaDescriptions = {
  share:
    "Cada linha mostra seu percentual sobre o total do grupo. A conta inclui até as linhas que não aparecem na tela.",
  pct_change:
    "É quanto o valor aumentou ou diminuiu em porcentagem. A comparação usa o período imediatamente anterior e fica em branco se ele faltar ou tiver valor zero.",
  div: "É o resultado da divisão indicada acima. Se o divisor for zero, o resultado fica em branco.",
  sum: "É a soma dos valores do grupo.",
  count: "É a quantidade de registros com valor informado, incluindo repetições.",
  count_distinct: "É a quantidade de valores diferentes no grupo. Cada valor conta uma vez.",
  avg: "É a média dos valores informados no grupo.",
  median:
    "É o valor central depois de ordenar os valores do grupo. Se houver dois no centro, vale a média deles.",
  min: "É o menor valor informado no grupo.",
  max: "É o maior valor informado no grupo.",
} satisfies Record<(typeof functions)[number], string>;

function formulaDescription(input: FactRequest, index: number): string {
  const expr = input.expressions![index]!.expr;
  if (typeof expr === "object") return formulaDescriptions[expr.fn];
  if (typeof expr === "number") return "É um valor fixo usado na conta.";
  return measures.find((metric) => metric.name === expr)!.humanDescription;
}

export function projectFacts(input: Projection, all: Row[]): CatalogResult {
  if (all.length > MAX_GROUPS) return rejection("too_many_groups");
  const coverage = queueCoverage(input, all);
  const item = input.dataset;
  const period = appliedPeriod(input.period);
  const columns = columnsFor(input);
  const computed = calculations(input);
  if (!computed) return { status: "invalid", message: "Consulta indisponível." };
  const metrics = input.measures.map((name) => measures.find((metric) => metric.name === name)!);
  const analysis = {
    ...(input.excludedStudents ? { excludedStudents: input.excludedStudents } : {}),
    cuts: input.filters
      .filter((filter) => !redundantCut(input, filter))
      .map((filter) => {
        if (filter.column === "situacao" && filter.value === "DUE_THIS_MONTH")
          return "A vencer neste mês, sem vencidas";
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
      const { kind } = dimensions.find((axis) => axis.name === canonical(name))!;
      return { name, kind, label: axisLabel(input, name) };
    }),
    measures: metrics.map((metric) => ({
      name: metric.name,
      label: metricLabel(input, metric),
      unit: metric.unit,
      description: metric.humanDescription,
    })),
    formulas: computed.columns.map(({ as, formula, unit }, index) => ({
      description: formulaDescription(input, index),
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
  const rows = localOrder(input, all.slice(0, input.limit)).map((row) =>
    Object.fromEntries(columns.map(({ name }) => [name, row[name] ?? null])),
  );
  const model = projectModel({ input, period, columns, all, metrics, formulas: analysis.formulas });
  return { status: "ok", item, period, columns, rows, model, analysis };
}

const DAYS = "pendencia.dias_abertos";
function projectModel({
  input,
  period,
  columns,
  all,
  metrics,
  formulas,
}: {
  input: Projection;
  period: AppliedPeriod;
  columns: ResultColumn[];
  all: Row[];
  metrics: FactMeasure[];
  formulas: { name: string }[];
}): ReturnType<typeof modelView> {
  const safe =
    !input.filters.some((filter) => filter.column === "pagador") &&
    !columns.some((column) => column.identifiesPerson);
  const local = new Set([DAYS]);
  if (input.measures.includes(DAYS)) for (const formula of formulas) local.add(formula.name);
  const model = modelView({
    item: input.dataset,
    period,
    columns: columns.filter((column) => !column.identifiesPerson && !local.has(column.name)),
    nonAdditive: [
      ...metrics
        .filter(({ aggregation }) => aggregation !== "sum" && aggregation !== "count")
        .map(({ name }) => name),
      ...formulas.map(({ name }) => name),
    ],
    rows: safe
      ? modelClassRows([...localOrder(input, all.slice(0, input.limit)), ...all.slice(input.limit)])
      : [],
    includeAllGroups: true,
    limit: input.limit,
    aggregated: safe,
  });
  if (!safe && !input.filters.some((filter) => filter.column === "pagador")) {
    model.withheld = all.length;
    model.totals = Object.fromEntries(
      metrics.flatMap(({ name, aggregation }) => {
        if (local.has(name) || (aggregation !== "sum" && aggregation !== "count")) return [];
        const values = all.map((row) => row[name]).filter((value) => typeof value === "number");
        return values.length > 0 ? [[name, values.reduce((sum, value) => sum + value, 0)]] : [];
      }),
    );
  }
  if (input.pending && input.pending.unavailable.length > 0)
    model.unavailable = input.pending.unavailable;
  return model;
}

function displayUnit(
  unit: FactMeasure["unit"] | "money_per_person" | "scalar",
): FactMeasure["unit"] {
  if (unit === "money_per_person") return "money";
  return unit === "scalar" ? "count" : unit;
}

type Projection = FactRequest & {
  excludedStudents?: number;
  pending?: PendingSnapshot | undefined;
};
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
      (measures.includes(DAYS) && item.days === null) ||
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
