import {
  saoPauloDateOnly,
  type SettlementHistory,
  type SettlementInput,
  type SettlementPayment,
} from "@lazuli/domain";
import { installmentTerms } from "./installment-terms.js";
import type { SettlementItem } from "./settlement-data.js";
import { toDateOnlyString } from "./shared.js";

type Adjustment = SettlementItem["adjustments"][number];

/** Entries that fit the others to a receipt entered out of order or cancelled. */
export const CORRECTION_REASONS = {
  BACKDATED_INTEREST: "Juros recalculados pela ordem real dos recebimentos",
  BACKDATED_FORGIVENESS: "Perdão de encargos recalculado pela ordem real dos recebimentos",
} as const;

/** What is waived has no type of its own: it is a discount or interest that only touches charges. */
export const chargeEntryType = (amountCents: number): "DISCOUNT" | "INTEREST" =>
  amountCents < 0 ? "DISCOUNT" : "INTEREST";

export const PUNCTUALITY_REASONS = {
  onTime: "Pontualidade contratual",
  granted: "Desconto de pontualidade concedido fora do prazo",
} as const;

/** The agreed late fee an agreement entered and took back: charged once, for nothing. */
export const CLEARED_LATE_FEE = "Multa zerada na negociação";

/** Known by its words while its receipt is not: a discount counts even before it is linked. */
export const isPunctualityDiscount = (row: Adjustment): boolean =>
  row.role === "RECEIPT_PUNCTUALITY" ||
  (row.role === null &&
    row.type === "DISCOUNT" &&
    (row.reason === PUNCTUALITY_REASONS.onTime || row.reason === PUNCTUALITY_REASONS.granted));

export const isBackdatedCorrection = (row: Pick<Adjustment, "role">): boolean =>
  row.role === "BACKDATED_INTEREST" || row.role === "BACKDATED_FORGIVENESS";

export function adjustmentDate(row: Pick<Adjustment, "effectiveDate" | "createdAt">): string {
  return row.effectiveDate ? toDateOnlyString(row.effectiveDate) : saoPauloDateOnly(row.createdAt);
}

function adjustmentFacts(item: SettlementItem, rows: Adjustment[]): SettlementPayment[] {
  return rows.map((row) => {
    const sourceId = row.paymentAllocationId ?? row.agreementId;
    return {
      date: adjustmentDate(row),
      amountCents: row.amountCents,
      recordedAt: recordedAt(item, row).toISOString(),
      ...(sourceId ? { sourceId } : {}),
      ...waiverOf(row),
      ...markOf(row),
    };
  });
}

const MARKS: Partial<
  Record<NonNullable<Adjustment["role"]>, NonNullable<SettlementPayment["mark"]>>
> = {
  BACKDATED_INTEREST: "correction",
  BACKDATED_FORGIVENESS: "correction",
  RECEIPT_WRITE_OFF: "forgiven",
};
function markOf(row: Adjustment): Pick<SettlementPayment, "mark"> {
  if (isPunctualityDiscount(row)) return { mark: "punctuality" };
  if (row.type === "LATE_FEE" || row.reason === CLEARED_LATE_FEE) return { mark: "lateFee" };
  const mark = row.role && MARKS[row.role];
  return mark ? { mark } : {};
}

/** A correction counts from when its receipt or negotiation was recorded, not from today. */
function recordedAt(item: SettlementItem, row: Adjustment): Date {
  if (row.role !== "BACKDATED_FORGIVENESS") return row.createdAt;
  const receipt = item.allocations.find((entry) => entry.id === row.paymentAllocationId);
  const agreement = item.agreements.find((entry) => entry.id === row.agreementId);
  return receipt?.paymentEntry.createdAt ?? agreement?.createdAt ?? row.createdAt;
}

/** Waivers chosen when nothing was open left no entry, but still hold if that changes. */
function pendingWaivers(item: SettlementItem): SettlementPayment[] {
  return item.allocations
    .filter((row) => isStanding(row))
    .flatMap((row) => {
      const recorded = new Set(
        item.adjustments
          .filter((entry) => entry.paymentAllocationId === row.id)
          .map((entry) => entry.role),
      );
      const fact = {
        date: toDateOnlyString(row.paymentEntry.date),
        amountCents: 0,
        sourceId: row.id,
        recordedAt: row.paymentEntry.createdAt.toISOString(),
      };
      return [
        ...(row.replacesInterest && !recorded.has("RECEIPT_REPLACED_INTEREST")
          ? [{ ...fact, waives: "newInterest" as const }]
          : []),
        ...(row.forgivesCharges && !recorded.has("RECEIPT_FORGIVENESS")
          ? [{ ...fact, waives: "everything" as const }]
          : []),
      ];
    });
}

/** What a waiver was meant to take back, so it can be fitted when an earlier payment appears. */
function waiverOf(row: Adjustment): Pick<SettlementPayment, "waives"> {
  if (row.role === "RECEIPT_REPLACED_INTEREST") return { waives: "newInterest" };
  if (row.role === "RECEIPT_FORGIVENESS") return { waives: "everything" };
  return {};
}

/** Less the discount agreed for any day; the terms are applied over what is left. */
export function agreedCents(item: Pick<SettlementItem, "amountCents" | "adjustments">): number {
  return item.adjustments
    .filter((row) => row.role === "FIXED_DISCOUNT")
    .reduce((sum, row) => sum + row.amountCents, item.amountCents);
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
  const others = adjustments.filter((row) => !isPosted(row) && row.role !== "FIXED_DISCOUNT");
  return {
    nominalCents: agreedCents(item),
    terms: settlementTerms(item),
    payments: item.allocations.map((row) => ({
      sourceId: row.id,
      date: toDateOnlyString(row.paymentEntry.date),
      amountCents: standingCents(row),
      recordedAt: row.paymentEntry.createdAt.toISOString(),
    })),
    refunds: item.allocations.flatMap((row) =>
      row.reversals
        .filter((line) => line.reversal.kind === "REFUND" && !line.leftOut)
        .map((line) => ({
          sourceId: row.id,
          date: toDateOnlyString(line.reversal.occurredOn),
          amountCents: line.amountCents,
          recordedAt: line.reversal.createdAt.toISOString(),
        })),
    ),
    principalAdjustments: adjustmentFacts(
      item,
      others.filter((row) => !isCharge(row)),
    ),
    chargeAdjustments: [
      ...adjustmentFacts(
        item,
        others.filter((row) => isCharge(row)),
      ),
      ...pendingWaivers(item),
    ],
    postedInterest: adjustmentFacts(item, posted),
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
      .filter((row) => row.grantsPunctuality && isStanding(row))
      .map((row) => toDateOnlyString(row.paymentEntry.date)),
  };
}

/**
 * What a receipt was worth once cancellations are taken out; a refund is a later fact, unless the
 * due date was corrected after it.
 */
export function standingCents(row: SettlementItem["allocations"][number]): number {
  return row.reversals
    .filter((line) => line.reversal.kind === "CANCELLATION" || line.leftOut)
    .reduce((sum, line) => sum - line.amountCents, row.amountCents);
}

/**
 * False for a cancelled receipt, also when part of it had been given back before: what was chosen
 * on it no longer counts. One given back in full was still paid, and stands, unless it was left out.
 */
export const isStanding = (row: SettlementItem["allocations"][number]): boolean =>
  netCents(row) > 0 ||
  (row.reversals.every((line) => line.reversal.kind !== "CANCELLATION") &&
    (standingCents(row) > 0 || !row.reversals.some((line) => line.leftOut)));

/** What is still held from a receipt, after cancellations and refunds. */
export function netCents(row: SettlementItem["allocations"][number]): number {
  return row.reversals.reduce((sum, line) => sum - line.amountCents, row.amountCents);
}

/** What the lists show as owed: everything on the books, less what is still held. */
export function listedBalanceCents(item: SettlementItem): number {
  return (
    item.amountCents +
    item.adjustments.reduce((sum, row) => sum + row.amountCents, 0) -
    item.allocations.reduce((sum, row) => sum + netCents(row), 0)
  );
}

/** A contract without a rate or a discount has no such term: nothing is worked out for it. */
export function settlementTerms(item: SettlementItem): SettlementInput["terms"] {
  const terms = installmentTerms(item);
  return {
    dueDate: toDateOnlyString(item.agreements[0]?.previousDueDate ?? item.dueDate),
    monthlyPct: terms?.interestRatePctMonthly ?? 0,
    discountPct: terms?.punctualityDiscountPct ?? 0,
  };
}

/** Charges and discounts are terms of the tuition only; a fee or a book under it has none. */
export function termsContract(item: SettlementItem): SettlementItem["order"]["contract"] {
  return item.order.kind === "TUITION" ? item.order.contract : null;
}

/**
 * The contract's fine for an installment paid after `after`: something to suggest, never owed by
 * itself. It is charged once, so it is gone when a fine still stands or nothing is open.
 */
export function suggestedLateFee(item: SettlementItem): { cents: number; after: string } | null {
  const cents = installmentTerms(item)?.fixedLateFeeCents ?? 0;
  if (cents <= 0 || item.adjustments.some((row) => row.type === "LATE_FEE" && row.amountCents > 0))
    return null;
  const chargedCents = item.adjustments.reduce((sum, row) => sum + row.amountCents, 0);
  const heldCents = item.allocations.reduce((sum, row) => sum + netCents(row), 0);
  if (item.amountCents + chargedCents - heldCents <= 0) return null;
  return { cents, after: toDateOnlyString(item.dueDate) };
}
