import { monthRange } from "@lazuli/validators";
import type { AppliedPeriod, Block } from "../../../src/agent-data/index.js";
import type { Plan, Row } from "./grader.js";

const fields: Record<string, Record<string, string>> = {
  receita_mensal: { mes: "mes", previsto: "parcela.previsto", recebido: "pagamento.recebido" },
  receita_anual: { ano: "ano", previsto: "parcela.previsto" },
  saldo_vencido: { saldo: "parcela.saldo", pagadores: "parcela.pagadores" },
  alunos_por_idade: { faixa_etaria: "faixa_etaria", alunos: "aluno.total" },
};
// Only compare values actually displayed by validated blocks. Never sum a series
// merely because the oracle expects a total.
type Projection = { rows: Row[]; form: string } | undefined;
type Source = { key: string; rows: Row[]; period?: AppliedPeriod | undefined };
type FixedProjection = NonNullable<Projection> & { plan: Plan; visibleForecast: boolean };
function cut({ key, period, rows }: Source): Pick<Plan, "period" | "filters"> | undefined {
  if (key === "receita_mensal") return monthlyCut({ key, rows, period });
  if (period?.kind !== "none") return;
  if (key === "saldo_vencido")
    return { filters: [{ column: "situacao", operator: "eq", value: "OVERDUE" }] };
  if (key === "alunos_por_idade") return {};
  if (key === "receita_anual" && rows.length === 1 && typeof rows[0]?.ano === "number")
    return { period: { from: String(rows[0].ano) + "-01", to: String(rows[0].ano) + "-12" } };
  return;
}
export function fixedResult(source: Source, block: Block): FixedProjection | undefined {
  const scope = cut(source);
  if (!scope) return;
  const projection = display(source, block);
  if (!projection) return;
  const columns = Object.keys(projection.rows[0]!);
  const measures = columns.filter((column) => column.includes("."));
  const groupBy = columns.filter((column) => !column.includes("."));
  const visibleForecast = source.key === "receita_mensal" && showsForecast(block);
  return { ...projection, visibleForecast, plan: { ...scope, measures, groupBy } };
}
function showsForecast(block: Block): boolean {
  if (block.type === "table") return block.columns.includes("previsto");
  return (
    block.type === "chart" &&
    block.series.some(
      (series) =>
        series.column === "previsto" &&
        (series.label === undefined || /^(?:receita )?previst[oa]$/iu.test(series.label.trim())),
    )
  );
}
function display({ key, rows }: Source, block: Block): Projection {
  const mapping = fields[key];
  if (!mapping || block.type === "text" || block.where?.length || rows.length === 0) return;
  if (block.type === "stat") return stat({ key, rows }, block);
  return series({ key, rows }, block);
}
function stat({ key, rows }: Source, block: Extract<Block, { type: "stat" }>): Projection {
  const mapping = fields[key]!;
  const name = mapping[block.column];
  if (!name || block.comparison || !rows.every((row) => typeof row[block.column] === "number"))
    return;
  if (block.aggregate === "first" && rows.length === 1)
    return { form: "number", rows: [{ [name]: rows[0]![block.column]! }] };
  if (block.aggregate !== "sum" || name !== "parcela.previsto") return;
  return {
    form: "number",
    rows: [{ [name]: rows.reduce((sum, row) => sum + Number(row[block.column]), 0) }],
  };
}
function series(
  { key, rows }: Source,
  block: Extract<Block, { type: "chart" | "table" }>,
): Projection {
  const mapping = fields[key]!;
  if (!plainSeries(block, rows.length)) return;
  const columns =
    block.type === "table"
      ? block.columns
      : [block.x, ...block.series.map((series) => series.column)];
  if (columns.some((column) => !Object.hasOwn(mapping, column))) return;
  let form = "table";
  if (block.type === "chart") form = block.series[0]!.mark === "bar" ? "bars" : "line";
  return {
    form,
    rows: rows.map((row) =>
      Object.fromEntries(columns.map((column) => [mapping[column]!, row[column] ?? null])),
    ),
  };
}

function plainSeries(block: Extract<Block, { type: "chart" | "table" }>, size: number): boolean {
  if (block.type === "table") return !block.limit || block.limit >= size;
  return (
    !block.splitBy &&
    block.series.every((series) => !series.transform || series.transform === "none")
  );
}

function monthlyCut({ rows, period }: Source): Pick<Plan, "period"> | undefined {
  if (period?.kind !== "months") return;
  const { from, to } = period;
  if (!monthRange.safeParse({ from, to }).success) return;
  const valid = rows.every(
    ({ mes }) =>
      typeof mes === "string" &&
      monthRange.safeParse({ from: mes, to: mes }).success &&
      mes >= from &&
      mes <= to,
  );
  return valid ? { period: { from, to } } : undefined;
}
