import { defineCatalogItem } from "../definition.js";
const CENTS = 100;
export const saldoVencido = defineCatalogItem({
  key: "saldo_vencido",
  title: "Saldo vencido hoje",
  description:
    "Saldo vencido em R$ e pagadores distintos em atraso hoje, considerando todos os anos.",
  provenance: { kind: "mirrors", read: "finance.analytics" },
  requires: ["revenue-totals"],
  period: "none",
  dimensions: { posicao: { label: "Posição", type: "date" } },
  groupBy: { default: ["posicao"], min: 1, max: 1 },
  filters: {},
  groupSizeMeasure: "pagadores",
  measures: {
    saldo: { label: "Saldo", type: "money" },
    pagadores: { label: "Pagadores", type: "number" },
  },
  export: { listing: "Recebíveis" },
  run: async (request, reads) => {
    const data = await reads.finance.analytics({ year: Number(request.today.split("-")[0]) });
    return {
      period: { kind: "none" },
      rows: [
        { posicao: data.asOf, saldo: data.overdueCents / CENTS, pagadores: data.overduePayers },
      ],
    };
  },
});
