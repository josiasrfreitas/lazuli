import { defineCatalogItem, type CatalogItem, type ItemOutput } from "../definition.js";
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
    beneficiarios: {
      label: "Beneficiários",
      humanDescription: "São as pessoas atendidas pelo pedido da parcela.",
      type: "text",
      identifiesPerson: true,
    },
    vencimento: {
      label: "Vencimento",
      humanDescription: "É a data em que a parcela deveria ter sido paga.",
      type: "date",
    },
    dias_atraso: {
      label: "Dias de atraso",
      humanDescription: "São os dias desde o vencimento da parcela até hoje.",
      type: "number",
    },
    saldo: {
      label: "Saldo",
      humanDescription: "É o que ainda falta pagar dessa parcela vencida.",
      type: "money",
    },
  },
  export: { listing: "Recebíveis" },
  run: (_request, reads) => overdueInstallments(reads),
});

type Reads = Parameters<CatalogItem["run"]>[1];

export async function overdueInstallments(reads: Reads, topPayers?: number): Promise<ItemOutput> {
  const { rows } = await reads.finance.overdueList();
  const selected = topPayers === undefined ? rows : largestBalances(rows, topPayers);
  return {
    period: { kind: "none" },
    rows: selected.map((row) => ({
      pagador: row.payer.name,
      beneficiarios: row.beneficiaries.map((person) => person.fullName).join(", "),
      vencimento: row.dueDate,
      dias_atraso: row.ledger.overdueDays,
      saldo: row.ledger.collectibleRemainingCents / CENTS,
    })),
  };
}

type Installment = Awaited<ReturnType<Reads["finance"]["overdueList"]>>["rows"][number];

function largestBalances(rows: readonly Installment[], limit: number): Installment[] {
  const payers = new Map<
    string,
    { id: string; name: string; cents: number; rows: Installment[] }
  >();
  for (const row of rows) {
    const { id, name } = row.payer;
    let payer = payers.get(id);
    if (!payer) {
      payer = { id, name, cents: 0, rows: [] };
      payers.set(id, payer);
    }
    payer.cents += row.ledger.collectibleRemainingCents;
    payer.rows.push(row);
  }
  return [...payers.values()]
    .toSorted(
      (left, right) =>
        right.cents - left.cents ||
        left.name.localeCompare(right.name, "pt-BR") ||
        left.id.localeCompare(right.id, "pt-BR"),
    )
    .slice(0, limit)
    .flatMap((payer) => payer.rows);
}
