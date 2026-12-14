import { defineCatalogItem } from "../definition.js";
const CENTS = 100;
export const posicaoRecebiveis = defineCatalogItem({
  key: "posicao_recebiveis",
  title: "Posição dos recebíveis",
  description:
    "Em R$, valores previstos e recebidos no mês corrente e saldo vencido de todos os anos hoje nas faixas de 1 a 7, 8 a 29 e 30 ou mais dias.",
  provenance: { kind: "mirrors", read: "finance.receivablesSnapshot" },
  requires: ["revenue-totals"],
  period: "none",
  dimensions: {},
  groupBy: { default: [], min: 0, max: 0 },
  filters: {},
  // One school-wide snapshot across all payers, without dimensions or filters.
  scalar: true,
  population: "school",
  measures: {
    previsto: { label: "Previsto", type: "money" },
    recebido: { label: "Recebido", type: "money" },
    vencido: { label: "Vencido", type: "money" },
    dias_1_7: { label: "1 a 7 dias", type: "money" },
    dias_8_29: { label: "8 a 29 dias", type: "money" },
    dias_30_mais: { label: "30 dias ou mais", type: "money" },
  },
  export: { listing: "Recebíveis" },
  run: async (_request, reads) => {
    const data = await reads.finance.receivablesSnapshot();
    return {
      period: { kind: "none" },
      rows: [
        {
          previsto: data.expectedThisMonthCents / CENTS,
          recebido: data.receivedThisMonthCents / CENTS,
          vencido: data.overdueCents / CENTS,
          dias_1_7: data.ageBuckets.days1To7Cents / CENTS,
          dias_8_29: data.ageBuckets.days8To30Cents / CENTS,
          dias_30_mais: data.ageBuckets.days30PlusCents / CENTS,
        },
      ],
    };
  },
});
