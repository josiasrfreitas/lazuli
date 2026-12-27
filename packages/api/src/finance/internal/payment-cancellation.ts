import { reconcileLaterFacts, refreshCorrections } from "./settlement-corrections.js";
import { loadSettlementItems, type SettlementItem } from "./settlement-data.js";
import { adjustmentDate, standingCents } from "./settlement-history.js";
import { correctInterest } from "./restructure-interest.js";
import type { FinanceDatabase } from "./shared.js";

type Adjustment = SettlementItem["adjustments"][number];
const CHOSEN_ON_RECEIPT = new Set<NonNullable<Adjustment["role"]>>([
  "RECEIPT_LATE_FEE",
  "RECEIPT_TYPED_INTEREST",
  "RECEIPT_REPLACED_INTEREST",
  "RECEIPT_FORGIVENESS",
]);

/**
 * A cancelled receipt never happened, so what was granted or charged because of it goes too. Run
 * after recording the cancellation, under the installments' lock. Contractual interest stays: it
 * accrued by the calendar, with or without the receipt.
 */
export async function releaseCancelledEntries(
  database: FinanceDatabase,
  input: { installmentIds: string[]; staffUserId: string },
): Promise<void> {
  await releaseEntries(database, input);
  // The receipt may have kept interest from an earlier due date that no longer accrued.
  await correctInterest(database, {
    items: await loadSettlementItems(database, input.installmentIds),
    staffUserId: input.staffUserId,
    now: new Date(),
  });
}

async function releaseEntries(
  database: FinanceDatabase,
  input: { installmentIds: string[]; staffUserId: string },
): Promise<void> {
  const items = await loadSettlementItems(database, input.installmentIds);
  const released = items.flatMap((item) =>
    item.adjustments.filter((row) => isUnearnedDiscount(item, row) || isCancelledCharge(item, row)),
  );
  if (released.length === 0) return refreshCorrections(database, input);
  await database.installmentAdjustment.updateMany({
    where: { id: { in: released.map((row) => row.id) } },
    data: { deletedAt: new Date(), updatedById: input.staffUserId },
  });
  await refreshCorrections(database, input);
  await reconcileLaterFacts(database, {
    ...input,
    installmentIds: [...new Set(released.map((row) => row.installmentId))],
  });
}

/** The discount is only recorded when the receipts up to its date settle the installment. */
function isUnearnedDiscount(item: SettlementItem, row: Adjustment): boolean {
  if (row.role !== "RECEIPT_PUNCTUALITY") return false;
  const date = adjustmentDate(row);
  const receivedCents = item.allocations
    .filter((entry) => entry.paymentEntry.date.toISOString().slice(0, date.length) <= date)
    .reduce((sum, entry) => sum + standingCents(entry), 0);
  return receivedCents < item.amountCents + row.amountCents;
}

/** Fees, typed interest and waivers chosen on a receipt that no longer stands. */
function isCancelledCharge(item: SettlementItem, row: Adjustment): boolean {
  if (row.role === null || !CHOSEN_ON_RECEIPT.has(row.role)) return false;
  const receipt = item.allocations.find((entry) => entry.id === row.paymentAllocationId);
  return receipt !== undefined && standingCents(receipt) === 0;
}
