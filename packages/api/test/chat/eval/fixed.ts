import type { Block } from "../../../src/agent-data/index.js";
import type { Row } from "./grader.js";

const fields: Record<string, Record<string, string>> = {
  receita_mensal: { mes: "mes", previsto: "parcela.previsto" },
  receita_anual: { ano: "ano", previsto: "parcela.previsto" },
  saldo_vencido: { saldo: "parcela.saldo", pagadores: "parcela.pagadores" },
  alunos_por_idade: { faixa_etaria: "faixa_etaria", alunos: "aluno.total" },
  frequencia_turma: {
    turma: "turma",
    presencas: "chamada.presencas",
    marcacoes: "chamada.marcacoes",
  },
};
// Only compare values actually displayed by validated blocks. Never sum a series
// merely because the oracle expects a total.
type Projection = { rows: Row[]; form: string } | undefined;
type Source = { key: string; rows: Row[] };
export function fixedResult({ key, rows }: Source, block: Block): Projection {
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
