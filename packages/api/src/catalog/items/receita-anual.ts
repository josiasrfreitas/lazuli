import { defineCatalogItem, catalogYear } from "../definition.js";
const CENTS = 100;
export const receitaAnual = defineCatalogItem({
  key: "receita_anual",
  title: "Cobranças e recebimentos anuais",
  description:
    "Em R$ no ano, cobranças programadas inclusive futuras, caixa recebido, vencimentos até hoje e valor liquidado desses vencimentos. A programação não é uma previsão de caixa.",
  provenance: { kind: "mirrors", read: "finance.analytics" },
  requires: ["revenue-totals"],
  period: "none",
  dimensions: { ano: { label: "Ano", type: "number" } },
  groupBy: { default: ["ano"], min: 1, max: 1 },
  filters: { ano: { label: "Ano (AAAA)" } },
  measures: {
    posicao: { label: "Posição", type: "date" },
    previsto: { label: "Previsto", type: "money" },
    recebido: { label: "Recebido", type: "money" },
    ate_hoje: { label: "Vencimentos até hoje", type: "money" },
    liquidado: { label: "Liquidado dos vencimentos até hoje", type: "money" },
  },
  export: { listing: "Fluxo de caixa" },
  run: async (request, reads) => {
    const data = await reads.finance.analytics({ year: catalogYear(request) });
    return {
      period: { kind: "none" },
      rows: [
        {
          ano: data.year,
          posicao: data.asOf,
          previsto: data.expectedCents / CENTS,
          recebido: data.receivedCents / CENTS,
          ate_hoje: data.maturedCents / CENTS,
          liquidado: data.settledMaturedCents / CENTS,
        },
      ],
    };
  },
});
