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
    posicao: {
      label: "Posição",
      humanDescription: "É a data de referência dos valores apresentados.",
      type: "date",
    },
    previsto: {
      label: "Previsto com descontos",
      humanDescription:
        "É a soma das cobranças com vencimento no ano. Entram também as que ainda vão vencer.",
      type: "money",
    },
    recebido: {
      label: "Recebido",
      humanDescription:
        "É o que entrou no caixa no ano até a data de referência, já descontados os estornos.",
      type: "money",
    },
    ate_hoje: {
      label: "Vencimentos até hoje",
      humanDescription:
        "É o valor previsto das parcelas do ano com vencimento até a data de referência.",
      type: "money",
    },
    liquidado: {
      label: "Liquidado dos vencimentos até hoje",
      humanDescription:
        "É a parte já quitada das parcelas do ano que venceram até a data de referência.",
      type: "money",
    },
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
