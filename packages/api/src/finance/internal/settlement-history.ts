import { saoPauloDateOnly, type SettlementInput, type SettlementPayment } from "@lazuli/domain";
import type { SettlementItem } from "./settlement-data.js";
import { toDateOnlyString } from "./shared.js";

type Adjustment = SettlementItem["adjustments"][number];
type Suspension = NonNullable<SettlementInput["suspensions"]>[number];

/** Every dated fact of one installment, before choosing the date it is looked at from. */
export type SettlementHistory = {
  nominalCents: number;
  terms: SettlementInput["terms"];
  payments: SettlementPayment[];
  refunds: SettlementPayment[];
  principalAdjustments: SettlementPayment[];
  chargeAdjustments: SettlementPayment[];
  /** Interest already on the books; only contractual interest counts as posted. */
  postedInterest: SettlementPayment[];
  suspensions: Suspension[];
};

/** Entries that fit later facts to a payment dated before them (see `settlement-corrections`). */
export const CORRECTION_REASONS = {
  interest: "Juros estornados por pagamento com data anterior",
  forgiveness: "Perdão de encargos ajustado por pagamento com data anterior",
} as const;

const hasReason = (row: Adjustment, reason: string): boolean =>
  row.type === "CORRECTION" && row.chargeOnly && row.reason === reason;
export const isBackdatedCorrection = (row: Adjustment): boolean =>
  Object.values(CORRECTION_REASONS).some((reason) => hasReason(row, reason));

export function adjustmentDate(row: Pick<Adjustment, "effectiveDate" | "createdAt">): string {
  return row.effectiveDate ? toDateOnlyString(row.effectiveDate) : saoPauloDateOnly(row.createdAt);
}

function adjustmentFacts(rows: Adjustment[]): SettlementPayment[] {
  return rows.map((row) => ({
    date: adjustmentDate(row),
    amountCents: row.amountCents,
    recordedAt: row.createdAt.toISOString(),
  }));
}

export function settlementHistory(
  item: SettlementItem,
  adjustments: Adjustment[] = item.adjustments,
): SettlementHistory {
  const contractual = item.order.kind === "TUITION" && item.order.contract !== null;
  const isPosted = (row: Adjustment): boolean =>
    contractual &&
    ((row.type === "INTEREST" && !row.chargeOnly) || hasReason(row, CORRECTION_REASONS.interest));
  // Interest typed at a payment is a plain charge.
  const isCharge = (row: Adjustment): boolean =>
    row.chargeOnly || row.type === "LATE_FEE" || row.type === "INTEREST";
  const posted = adjustments.filter((row) => isPosted(row));
  const others = adjustments.filter((row) => !isPosted(row));
  return {
    nominalCents: item.amountCents,
    terms: settlementTerms(item),
    payments: item.allocations.map((row) => ({
      sourceId: row.id,
      date: toDateOnlyString(row.paymentEntry.date),
      amountCents: standingCents(row),
      recordedAt: row.paymentEntry.createdAt.toISOString(),
    })),
    refunds: item.allocations.flatMap((row) =>
      row.reversals
        .filter((line) => line.reversal.kind === "REFUND")
        .map((line) => ({
          sourceId: row.id,
          date: toDateOnlyString(line.reversal.occurredOn),
          amountCents: line.amountCents,
          recordedAt: line.reversal.createdAt.toISOString(),
        })),
    ),
    principalAdjustments: adjustmentFacts(others.filter((row) => !isCharge(row))),
    chargeAdjustments: adjustmentFacts(others.filter((row) => isCharge(row))),
    postedInterest: adjustmentFacts(posted),
    suspensions: item.agreements.flatMap((row) =>
      row.newDueDate === null
        ? []
        : [
            {
              date: toDateOnlyString(row.effectiveDate),
              recordedAt: row.createdAt.toISOString(),
              newDueDate: toDateOnlyString(row.newDueDate),
            },
          ],
    ),
  };
}

/** What a receipt was worth once cancellations are taken out; a refund is a later fact. */
export function standingCents(row: SettlementItem["allocations"][number]): number {
  return row.reversals
    .filter((line) => line.reversal.kind === "CANCELLATION")
    .reduce((sum, line) => sum - line.amountCents, row.amountCents);
}

/** What is still held from a receipt, after cancellations and refunds. */
export function netCents(row: SettlementItem["allocations"][number]): number {
  return row.reversals.reduce((sum, line) => sum - line.amountCents, row.amountCents);
}

/** The history as it was known on a date: whatever happened afterwards is left out. */
export function settlementOn(history: SettlementHistory, date: string): SettlementInput {
  const known = <Fact extends { date: string }>(facts: Fact[]): Fact[] =>
    facts.filter((fact) => fact.date <= date);
  return {
    nominalCents: history.nominalCents,
    terms: history.terms,
    payments: known(history.payments),
    refunds: known(history.refunds),
    principalAdjustments: known(history.principalAdjustments),
    chargeAdjustments: known(history.chargeAdjustments),
    suspensions: known(history.suspensions),
    postedInterestCents: known(history.postedInterest).reduce(
      (sum, row) => sum + row.amountCents,
      0,
    ),
    effectiveDate: date,
  };
}

/** The date of the last thing that counts; a cancelled receipt no longer does. */
export function lastFactDate(history: SettlementHistory): string {
  const dates = [
    ...history.payments.filter((row) => row.amountCents > 0),
    ...history.refunds,
    ...history.principalAdjustments,
    ...history.chargeAdjustments,
    ...history.postedInterest,
    ...history.suspensions,
  ].map((fact) => fact.date);
  return dates.toSorted().at(-1) ?? history.terms.dueDate;
}

/** A contract without a rate or a discount has no such term: nothing is worked out for it. */
export function settlementTerms(item: SettlementItem): SettlementInput["terms"] {
  const contract = item.order.kind === "TUITION" ? item.order.contract : null;
  return {
    dueDate: toDateOnlyString(item.agreements[0]?.previousDueDate ?? item.dueDate),
    monthlyPct: contract?.interestRatePctMonthly?.toNumber() ?? 0,
    discountPct: contract?.punctualityDiscountPct?.toNumber() ?? 0,
  };
}
