import type { CatalogClient } from "../../catalog/client.js";
import type { CatalogEntry } from "../../catalog/listing.js";
import type { StaffUser } from "../../trpc/context.js";
import { missingCapability } from "../../catalog/run.js";
import { facts, measures } from "../semantic/facts/index.js";
import { dimensions } from "../semantic/dimensions.js";
import { functions } from "../query/expressions/index.js";

const periods = { months: "{from,to} AAAA-MM", semester: "{semester}", none: "—" };

function line(item: CatalogEntry): string {
  const filters = item.filters.map(({ name, values }) =>
    values ? `${name}(${values.join("|")})` : name,
  );
  const dimensions = item.dimensions.map(({ name }) => name);
  const columns = item.columns.map(({ name, type }) => `${name}:${type}`);
  const { min, max, default: defaults } = item.groupBy;
  return [
    item.key + ": " + item.title,
    periods[item.period],
    `groupBy[${min}..${max}] ${dimensions.join(",")} padrão [${defaults.join(",")}]`,
    filters.length > 0 ? "filters " + filters.join(",") : "",
    columns.join(","),
  ]
    .filter(Boolean)
    .join("|");
}

export function fixedItems(items: readonly CatalogEntry[]): CatalogEntry[] {
  return items.filter(
    ({ key }) =>
      ![
        "saldo_vencido",
        "alunos_por_idade",
        "atraso_por_faixa",
        "receita_mensal",
        "frequencia_turma",
        "parcelas_vencidas",
        "posicao_recebiveis",
      ].includes(key),
  );
}

/** Cacheable prefix in registry order, with no clock, request or person identifiers. */
export function compactListing(client: CatalogClient): string {
  const entries = fixedItems(client.list("model").items);
  if (entries.length === 0) return "";
  return [
    "Fixos sem fato equivalente. input opcional: period, groupBy, filters (objeto), sort, limit. — sem período.",
    ...entries.map((item) => line(item)),
  ].join("\n");
}

export function available(access: StaffUser): {
  fields: typeof measures;
  sources: (typeof facts)[number][];
  axes: (typeof dimensions)[number][];
} {
  const fields = measures.filter(
    (metric) =>
      !missingCapability(
        { staffUser: access, client: "chat" },
        metric.requires === "administrative" ? [] : [metric.requires],
      ),
  );
  const sources = facts.filter((entry) => entry.measures.some((metric) => fields.includes(metric)));
  return {
    fields,
    sources,
    axes: dimensions.filter(
      (axis) =>
        (axis.name !== "pagador_contrato" ||
          !missingCapability({ staffUser: access, client: "chat" }, ["contracts-receivables"])) &&
        sources.some((entry) => entry.dimensions.some((candidate) => candidate.name === axis.name)),
    ),
  };
}
export function factIndex(access: StaffUser): string {
  const { fields, sources, axes } = available(access);
  return [
    "Sem renda familiar ou salários dos pais. Esclareça o que contar e receita ambígua (prevista ou recebida) sem consulta.",
    "Alunos ativos por turma, trilha e estágio, mesmo sem turma: aluno.total. Vínculos: matricula.ativos. Rematrícula: rematricula.alunos, filtro situacao_rematricula.",
    "Valor específico: filters. Aulas sem registro é valor de grupo em pendencia.total (operator eq). Presenças: chamada.presencas, sem eixo para total no mês, mes para série mensal, semana para série semanal.",
    "Priorize fatos e expressões. key fatos: " +
      sources
        .map((entry) => (entry.name === "parcela" ? "Parcela por vencimento" : entry.name))
        .join(", "),
    axes
      .map((axis) =>
        axis.name === "idade_faixa" ? axis.name + " (" + axis.label + ")" : axis.name,
      )
      .join(","),
    "Caminhos por aluno ou turma: use os eixos com ponto do esquema.",
    ...(axes.some((axis) => axis.name === "turma")
      ? [
          "Por turma: turma (nome do portal). Por professor: professor (tabela local). semestre_turma identifica o semestre.",
        ]
      : []),
    ...fields.map(
      (metric) => metric.name + ":" + metric.unit + " " + metric.description.split(". ")[0],
    ),
    ...(fields.some((metric) => metric.name === "pagamento.recebido")
      ? [
          "Vencidas: situacao eq OVERDUE. Valor: parcela.saldo. Quantidade: parcela.parcelas. Faixas: faixa_atraso (30/60/90 dias), faixa_posicao (1–7, 8–29, 30+).",
          "Uma projeção de receita já define a medida: consulte logo parcela.previsto por mes de vencimento, sem pedir esclarecimento. Explique que são os vencimentos das parcelas registradas, não garantia de entrada no caixa.",
          "Entradas no caixa: pagamento.recebido por movimento (mes, metodo). Previsto: parcela.previsto por vencimento. Taxa de recebimento: parcela.taxa_recebimento, nunca divida caixa por previsto.",
        ]
      : []),
    "expressions: " + functions.join(",") + "; termine na chamada.",
  ].join("\n");
}
