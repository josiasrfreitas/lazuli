import { defineCatalogItem, type Row } from "../definition.js";

const CENTS = 100;
const YEAR_LENGTH = 4;

/** The calendar years a month range touches. */
function yearsOf(from: string, to: string): number[] {
  const first = Number(from.slice(0, YEAR_LENGTH));
  const last = Number(to.slice(0, YEAR_LENGTH));
  return Array.from({ length: last - first + 1 }, (_unused, index) => first + index);
}

/**
 * Mirrors the monthly series of `finance.analytics`, through the finance module (ADR 0018):
 * expected (installments due in the month), received (payments in the month) and open balance.
 * Cents become reais and nothing is recomputed. Exporting follows the "Fluxo de caixa" listing.
 */
export const monthlyRevenue = defineCatalogItem({
  key: "receita_mensal",
  title: "Receita prevista e recebida por mês",
  description:
    "Por mês, em R$: previsto (parcelas com vencimento no mês), recebido (pagamentos no mês), saldo em aberto e percentual recebido.",
  provenance: { kind: "mirrors", read: "finance.analytics" },
  requires: ["revenue-totals"],
  period: "months",
  dimensions: { mes: { label: "Mês", type: "date" } },
  groupBy: { default: ["mes"], min: 1, max: 1 },
  filters: {},
  // finance.analytics totals the entire school per month. No payer or class can be selected.
  population: "school",
  measures: {
    previsto: { label: "Previsto", type: "money", additive: true },
    recebido: { label: "Recebido", type: "money", additive: true },
    em_aberto: { label: "Em aberto", type: "money", additive: true },
  },
  derived: {
    recebido_pct: {
      label: "Recebido sobre previsto",
      derive: { kind: "ratio", numerator: "recebido", denominator: "previsto" },
    },
  },
  export: { listing: "Fluxo de caixa" },
  run: async (request, reads) => {
    const { from, to } =
      request.period.kind === "months"
        ? request.period
        : { from: request.today, to: request.today };
    const rows: Row[] = [];
    for (const year of yearsOf(from, to)) {
      const analytics = await reads.finance.analytics({ year });
      for (const month of analytics.months)
        if (month.month >= from && month.month <= to)
          rows.push({
            mes: month.month,
            previsto: month.expectedCents / CENTS,
            recebido: month.receivedCents / CENTS,
            em_aberto: month.balanceCents / CENTS,
          });
    }
    return { rows, period: { kind: "months", from, to } };
  },
});
