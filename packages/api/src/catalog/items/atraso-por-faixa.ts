import { defineCatalogItem } from "../definition.js";
const CENTS = 100;
export const atrasoPorFaixa = defineCatalogItem({
  key: "atraso_por_faixa",
  title: "Atrasos por faixa de dias",
  description:
    "Saldo vencido em R$, sem multa nem juros, e quantidade de parcelas, não de pagadores, por faixa de dias de atraso hoje, de todos os anos.",
  provenance: { kind: "mirrors", read: "finance.analytics" },
  requires: ["revenue-totals"],
  period: "none",
  dimensions: { faixa: { label: "Faixa", type: "category", source: "controlled" } },
  groupBy: { default: ["faixa"], min: 1, max: 1 },
  filters: {},
  measures: {
    saldo: {
      label: "Saldo",
      humanDescription:
        "É o que ainda falta receber das parcelas nesta faixa de atraso. Entram vencimentos de qualquer ano.",
      type: "money",
    },
    parcelas: {
      label: "Parcelas em atraso",
      humanDescription: "São as parcelas que continuam em atraso hoje. Um pagador pode ter várias.",
      type: "number",
    },
  },
  export: { listing: "Recebíveis" },
  run: async (request, reads) => {
    const data = await reads.finance.analytics({ year: Number(request.today.split("-")[0]) });
    return {
      period: { kind: "none" },
      rows: data.aging.map((bucket) => ({
        faixa: bucket.label,
        saldo: bucket.balanceCents / CENTS,
        parcelas: bucket.count,
      })),
    };
  },
});
