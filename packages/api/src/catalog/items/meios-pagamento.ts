import { defineCatalogItem, catalogYear } from "../definition.js";
const CENTS = 100;
export const meiosPagamento = defineCatalogItem({
  key: "meios_pagamento",
  title: "Recebimentos por meio de pagamento",
  description:
    "Valor recebido líquido de estornos em R$ e quantidade de pagamentos por meio no ano até a posição.",
  provenance: { kind: "mirrors", read: "finance.analytics" },
  requires: ["revenue-totals"],
  period: "none",
  dimensions: { metodo: { label: "Meio de pagamento", type: "category", source: "free-text" } },
  groupBy: { default: ["metodo"], min: 1, max: 1 },
  filters: { ano: { label: "Ano (AAAA)" } },
  measures: {
    recebido: {
      label: "Recebido",
      humanDescription:
        "É o valor recebido por esse meio no ano até a data consultada. Os estornos já foram descontados.",
      type: "money",
    },
    pagamentos: {
      label: "Pagamentos",
      humanDescription:
        "É a quantidade de pagamentos registrados por esse meio no ano até a data consultada. Pagamentos totalmente estornados ficam de fora.",
      type: "number",
    },
  },
  export: { listing: "Fluxo de caixa" },
  run: async (request, reads) => {
    const data = await reads.finance.analytics({ year: catalogYear(request) });
    return {
      period: { kind: "none" },
      rows: data.methods.map((row) => ({
        metodo: row.label,
        recebido: row.receivedCents / CENTS,
        pagamentos: row.count,
      })),
    };
  },
});
