import {
  saoPauloDateOnly,
  type SettlementHistory,
  type SettlementInput,
  type SettlementPayment,
} from "@lazuli/domain";
import type { SettlementItem } from "./settlement-data.js";
import { toDateOnlyString } from "./shared.js";

type Adjustment = SettlementItem["adjustments"][number];

/** Entries that fit later facts to a payment dated before them (see `settlement-corrections`). */
export const CORRECTION_REASONS = {
  BACKDATED_INTEREST: "Juros estornados por pagamento com data anterior",
  BACKDATED_FORGIVENESS: "Perdão de encargos ajustado por pagamento com data anterior",
} as const;

export const isBackdatedCorrection = (row: Pick<Adjustment, "role">): boolean =>
  row.role === "BACKDATED_INTEREST" || row.role === "BACKDATED_FORGIVENESS";

export function adjustmentDate(row: Pick<Adjustment, "effectiveDate" | "createdAt">): string {
  return row.effectiveDate ? toDateOnlyString(row.effectiveDate) : saoPauloDateOnly(row.createdAt);
}

function adjustmentFacts(rows: Adjustment[]): SettlementPayment[] {
  return rows.map((row) => ({
    date: adjustmentDate(row),
    amountCents: row.amountCents,
    recordedAt: recordedWith(row, rows).toISOString(),
    ...waiverOf(row),
  }));
}

/** A correction counts from when the waiver it fits was recorded: before that day's payment. */
function recordedWith(row: Adjustment, rows: Adjustment[]): Date {
  if (row.role !== "BACKDATED_FORGIVENESS") return row.createdAt;
  const waivers = rows.filter(
    (other) =>
      !isBackdatedCorrection(other) &&
      other.amountCents < 0 &&
      adjustmentDate(other) === adjustmentDate(row),
  );
  return (
    waivers.toSorted((left, right) => +left.createdAt - +right.createdAt).at(-1)?.createdAt ??
    row.createdAt
  );
}

/** What a waiver was meant to take back, so it can be fitted when an earlier payment appears. */
function waiverOf(row: Adjustment): Pick<SettlementPayment, "waives"> {
  if (row.role === "RECEIPT_REPLACED_INTEREST") return { waives: "newInterest" };
  if (row.role === "RECEIPT_FORGIVENESS") return { waives: "everything" };
  return {};
}

export function settlementHistory(
  item: SettlementItem,
  adjustments: Adjustment[] = item.adjustments,
): SettlementHistory {
  const contractual = item.order.kind === "TUITION" && item.order.contract !== null;
  const isPosted = (row: Adjustment): boolean =>
    contractual &&
    ((row.type === "INTEREST" && !row.chargeOnly) || row.role === "BACKDATED_INTEREST");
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
    grantDates: item.allocations
      .filter((row) => row.grantsPunctuality && standingCents(row) > 0)
      .map((row) => toDateOnlyString(row.paymentEntry.date)),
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
