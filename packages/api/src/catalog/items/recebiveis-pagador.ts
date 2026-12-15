import { defineCatalogItem, type Row, CatalogInputError } from "../definition.js";
const CENTS = 100;
export const recebiveisPagador = defineCatalogItem({
  key: "recebiveis_pagador",
  title: "Recebíveis por pagador",
  description:
    "Parcelas por pagador e beneficiários hoje, com valor pago e saldo cobrável em R$ e maior atraso em dias. O filtro de vencidas restringe os totais às parcelas em atraso.",
  provenance: { kind: "new-pending", read: "finance.installments" },
  requires: ["contracts-receivables"],
  period: "none",
  dimensions: {},
  groupBy: { default: [], min: 0, max: 0 },
  filters: { situacao: { label: "Situação", values: ["todas", "vencidas"] } },
  measures: {
    pagador: {
      label: "Pagador",
      humanDescription: "É a pessoa responsável pelas parcelas.",
      type: "text",
      identifiesPerson: true,
    },
    beneficiarios: {
      label: "Beneficiários",
      humanDescription: "São as pessoas atendidas pelos pedidos desse pagador.",
      type: "text",
      identifiesPerson: true,
    },
    parcelas: {
      label: "Parcelas",
      humanDescription: "É a quantidade de parcelas do pagador que atendem aos filtros.",
      type: "number",
    },
    pago: {
      label: "Pago",
      humanDescription:
        "É o valor já pago nas parcelas do grupo. Na consulta só de vencidas, esse campo fica em branco.",
      type: "money",
    },
    saldo: {
      label: "Saldo",
      humanDescription: "É o que ainda pode ser cobrado nas parcelas do grupo.",
      type: "money",
    },
    maior_atraso: {
      label: "Maior atraso em dias",
      humanDescription: "É o número de dias de atraso da parcela mais atrasada do grupo.",
      type: "number",
    },
  },
  export: { listing: "Recebíveis" },
  run: async (request, reads) => {
    const rows: Row[] = [];
    const view = request.filters.situacao === "vencidas" ? "overdue" : "grouped";
    let page = 1;
    for (;;) {
      const result = await reads.finance.installments({ view, page });
      if (result.view !== "grouped" && result.view !== "overdue")
        throw new CatalogInputError("Não foi possível agrupar os recebíveis.");
      for (const group of result.groups)
        rows.push({
          pagador: group.payer.name,
          beneficiarios: group.beneficiaries.map((person) => person.fullName).join(", "),
          parcelas: group.installmentCount,
          pago: "paidAmountCents" in group ? group.paidAmountCents / CENTS : null,
          saldo: group.collectibleBalanceCents / CENTS,
          maior_atraso: group.maxOverdueDays,
        });
      if (page >= result.pageCount) break;
      page++;
    }
    return { period: { kind: "none" }, rows };
  },
});
