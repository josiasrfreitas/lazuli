import type { FinanceContract, FinanceSchedule } from "./contract-conditions";

type TuitionTerms = Pick<
  FinanceContract,
  "baseMonthlyAmountCents" | "monthlyAmountCents" | "scholarshipPct"
>;

/** Reconciles the displayed item prices with the school's adjusted receivable ledger. */
export function invoiceTotals(
  rows: FinanceSchedule[],
  tuition?: TuitionTerms,
): {
  subtotal: number;
  discounts: number;
  fee: number;
  adjustments: number;
  received: number;
  balance: number;
} {
  const gross = rows.reduce(
    (sum, row) => sum + (row.material?.chargedAmountCents ?? row.totalCents),
    0,
  );
  const discounts = rows.reduce((sum, row) => sum + itemDiscount(row, tuition), 0);
  const fee = rows.reduce((sum, row) => sum + (row.material?.cardFeeCents ?? 0), 0);
  const received = rows.reduce((sum, row) => sum + row.collection.receivedCents, 0);
  const balance = rows.reduce((sum, row) => sum + row.collection.balanceCents, 0);
  return {
    subtotal: gross + discounts,
    discounts,
    fee,
    adjustments: received + balance - (gross - fee),
    received,
    balance,
  };
}

function itemDiscount(row: FinanceSchedule, tuition?: TuitionTerms): number {
  if (row.material)
    return Math.max(
      0,
      row.material.listPriceCents - (row.material.chargedAmountCents ?? row.totalCents),
    );
  if (row.kind !== "TUITION" || !tuition || tuition.scholarshipPct <= 0) return 0;
  const monthlyDiscount = (tuition.baseMonthlyAmountCents ?? 0) - (tuition.monthlyAmountCents ?? 0);
  return Math.max(0, monthlyDiscount) * row.installmentCount;
}
