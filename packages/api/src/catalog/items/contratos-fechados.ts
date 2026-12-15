import { defineCatalogItem, catalogYear } from "../definition.js";

const CENTS = 100;
export const contratosFechados = defineCatalogItem({
  key: "contratos_fechados",
  title: "Fechamentos comerciais por mês",
  description:
    "Quantidade de contratos por mês de acordo no ano, volume nominal do prazo completo e mensalidade equivalente em R$, inclusive renovações. Não mede caixa recebido.",
  provenance: { kind: "new-pending", read: "finance.contractClosings" },
  requires: ["revenue-totals"],
  period: "none",
  dimensions: { mes: { label: "Mês", type: "date" } },
  groupBy: { default: ["mes"], min: 1, max: 1 },
  filters: { ano: { label: "Ano (AAAA)" } },
  measures: {
    contratos: {
      label: "Contratos",
      humanDescription: "São os contratos fechados no mês do acordo. Renovações também entram.",
      type: "number",
    },
    volume: {
      label: "Volume contratado",
      humanDescription:
        "É a soma das mensalidades de todo o prazo contratado. Só entram contratos com valor e duração definidos. O dinheiro pode ainda não ter entrado.",
      type: "money",
    },
    mensalidade: {
      label: "Mensalidade equivalente",
      humanDescription:
        "É a soma dos valores mensais dos contratos fechados no mês. Só entram contratos com valor e duração definidos.",
      type: "money",
    },
  },
  export: { listing: "Contratos fechados" },
  run: async (request, reads) => {
    const data = await reads.finance.contractClosings({ year: catalogYear(request) });
    return {
      period: { kind: "none" },
      rows: data.months.map((row) => ({
        mes: row.month,
        contratos: row.count,
        volume: row.projectedCents / CENTS,
        mensalidade: row.monthlyEquivalentCents / CENTS,
      })),
    };
  },
});
