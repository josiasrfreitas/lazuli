import { defineCatalogItem } from "../definition.js";
const CENTS = 100;
export const parcelasVencidas = defineCatalogItem({
  key: "parcelas_vencidas",
  title: "Parcelas vencidas por pagador",
  description:
    "Uma linha por parcela vencida com saldo cobrável hoje, pagador, beneficiários, vencimento, dias em atraso e saldo em R$.",
  provenance: { kind: "mirrors", read: "finance.overdueList" },
  requires: ["contracts-receivables"],
  period: "none",
  dimensions: { pagador: { label: "Pagador", type: "text", identifiesPerson: true } },
  groupBy: { default: [], min: 0, max: 0 },
  filters: {},
  measures: {
    beneficiarios: { label: "Beneficiários", type: "text", identifiesPerson: true },
    vencimento: { label: "Vencimento", type: "date" },
    dias_atraso: { label: "Dias de atraso", type: "number" },
    saldo: { label: "Saldo", type: "money" },
  },
  export: { listing: "Recebíveis" },
  run: async (_request, reads) => {
    const { rows } = await reads.finance.overdueList();
    return {
      period: { kind: "none" },
      rows: rows.map((row) => ({
        pagador: row.payer.name,
        beneficiarios: row.beneficiaries.map((person) => person.fullName).join(", "),
        vencimento: row.dueDate,
        dias_atraso: row.ledger.overdueDays,
        saldo: row.ledger.collectibleRemainingCents / CENTS,
      })),
    };
  },
});
