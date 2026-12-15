import type { CatalogClient } from "../../catalog/client.js";
import type { CatalogEntry } from "../../catalog/listing.js";
import type { StaffUser } from "../../trpc/context.js";
import { missingCapability } from "../../catalog/run.js";
import { pathsFor } from "../semantic/relationships.js";
import { facts, measures } from "../semantic/facts/index.js";
import { dimensions, classAttributes } from "../semantic/dimensions.js";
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
    "filters " + (filters.join(",") || "—"),
    columns.join(","),
  ].join(" | ");
}

/** Cacheable prefix in registry order, with no clock, request or person identifiers. */
export function compactListing(client: CatalogClient): string {
  const entries = client.list("model").items;
  if (entries.length === 0) return "";
  return [
    "input opcional por campo: period, groupBy (lista), filters (objeto de textos), sort {column,direction:asc|desc}, limit (1..5000). — indica campo indisponível.",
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
    "recebiveis: " +
      sources
        .map((entry) => (entry.name === "parcela" ? "Parcela por vencimento" : entry.name))
        .join(", "),
    axes.map((axis) => axis.name).join(","),
    "Caminhos por aluno ou turma (até 3 níveis): " +
      pathsFor(axes.map((axis) => axis.name)).join(", "),
    ...(axes.some((axis) => axis.name === "turma")
      ? [
          "turma (nome do portal na interface) → " +
            classAttributes.map((axis) => axis.name).join(", ") +
            ". Professor local: use groupBy ['professor'] e form table.",
        ]
      : []),
    ...fields.map(
      (metric) => metric.name + ":" + metric.unit + " " + metric.description.split(". ")[0],
    ),
    ...(fields.some((metric) => metric.name === "pagamento.recebido")
      ? [
          "Entradas no caixa por mês e método: pagamento.recebido com mes,metodo. Para taxa use parcela.taxa_recebimento sem expressions, nunca divida caixa por previsto.",
        ]
      : []),
    ...(fields.some((metric) => metric.name === "parcela.ticket")
      ? [
          'Receita e ticket médio por turma: groupBy ["turma"], measures ["parcela.previsto","parcela.ticket"], form "table". Sem limit ou period, salvo pedido explícito.',
        ]
      : []),
    "expressions: " + functions.join(",") + "; termine na chamada.",
  ].join("\n");
}
