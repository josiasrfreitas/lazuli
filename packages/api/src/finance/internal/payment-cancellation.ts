import { reconcileLaterFacts, refreshCorrections } from "./settlement-corrections.js";
import {
  loadSettlementItems,
  PUNCTUALITY_REASONS,
  type SettlementItem,
} from "./settlement-data.js";
import { adjustmentDate, standingCents } from "./settlement-history.js";
import { RECEIPT_CHARGE_REASONS } from "./settlement-write.js";
import type { FinanceDatabase } from "./shared.js";

type Adjustment = SettlementItem["adjustments"][number];
type Allocation = SettlementItem["allocations"][number];
const PUNCTUALITY: string[] = Object.values(PUNCTUALITY_REASONS);
const RECEIPT_CHARGES: string[] = Object.values(RECEIPT_CHARGE_REASONS);

/**
 * A cancelled receipt never happened, so what was granted or charged because of it goes too. Run
 * after recording the cancellation, under the installments' lock. Contractual interest stays: it
 * accrued by the calendar, with or without the receipt.
 */
export async function releaseCancelledEntries(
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
  if (row.type !== "DISCOUNT" || !PUNCTUALITY.includes(row.reason ?? "")) return false;
  const date = adjustmentDate(row);
  const receivedCents = item.allocations
    .filter((entry) => entry.paymentEntry.date.toISOString().slice(0, date.length) <= date)
    .reduce((sum, entry) => sum + standingCents(entry), 0);
  return receivedCents < item.amountCents + row.amountCents;
}

/**
 * Fees, typed interest and waivers carry no reference to their receipt, but they are recorded right
 * before it under the installment's lock: they belong to the first receipt recorded after them.
 */
function isCancelledCharge(item: SettlementItem, row: Adjustment): boolean {
  if (!RECEIPT_CHARGES.includes(row.reason ?? "")) return false;
  const receipt = item.allocations
    .filter((entry) => entry.paymentEntry.createdAt >= row.createdAt)
    .toSorted((left, right) => recordedAt(left) - recordedAt(right))
    .at(0);
  return (
    receipt !== undefined &&
    +receipt.paymentEntry.date === +(row.effectiveDate ?? 0) &&
    standingCents(receipt) === 0
  );
}

function recordedAt(allocation: Allocation): number {
  return +allocation.paymentEntry.createdAt;
}
