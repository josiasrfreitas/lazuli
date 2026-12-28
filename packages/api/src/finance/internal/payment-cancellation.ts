import type { AdjustmentOwners } from "@lazuli/db";
import { settlementCorrections } from "@lazuli/domain";
import { linkEntries } from "./payment-store.js";
import { correctInterest } from "./restructure-interest.js";
import { reconcileCancellation, reconcileLaterFacts } from "./settlement-corrections.js";
import { persistReplay, replaySettlement } from "./settlement-replay.js";
import { loadRecordedItems, loadSettlementItems, type SettlementItem } from "./settlement-data.js";
import {
  adjustmentDate,
  isBackdatedCorrection,
  isPunctualityDiscount,
  isStanding,
  listedBalanceCents,
  netCents,
  settlementHistory,
  standingCents,
} from "./settlement-history.js";
import { type FinanceDatabase, toDateOnlyString } from "./shared.js";

type Adjustment = SettlementItem["adjustments"][number];
const CHOSEN_ON_RECEIPT = new Set<NonNullable<Adjustment["role"]>>([
  "RECEIPT_LATE_FEE",
  "RECEIPT_TYPED_INTEREST",
  "RECEIPT_REPLACED_INTEREST",
  "RECEIPT_FORGIVENESS",
  "RECEIPT_WRITE_OFF",
]);

type Holdings = { installmentIds: string[]; staffUserId: string };
type Reversal = Holdings & { paymentAllocationIds: string[] };

/**
 * A cancelled receipt never happened: what was granted or charged because of it goes too, and
 * whatever was recorded after it is worked out again without it. Run after recording the
 * cancellation, under the installments' lock.
 */
export async function settleCancellation(
  database: FinanceDatabase,
  input: Reversal,
): Promise<void> {
  await dropEmptyHoldings(database, input);
  const unlinked = await linkEntries(database, input.installmentIds);
  // Money already beyond the debt, from before these rules, must not stop a cancellation.
  const loaded = await loadRecordedItems(database, input.installmentIds);
  const items = loaded.filter((item) => listedBalanceCents(item) >= 0);
  const installmentIds = items.map((item) => item.id);
  const others: SettlementItem[] = [];
  for (const item of items) {
    const uncertain = unlinked.some((row) => row.installmentId === item.id);
    if (uncertain || !(await enterAgain(database, { ...input, item }))) others.push(item);
  }
  await release(database, {
    ...input,
    select: isCancelledCharge(unlinked),
    items: others,
  });
  await release(database, {
    ...input,
    select: isUnearnedDiscount,
    items: await loadRecordedItems(
      database,
      others.map((item) => item.id),
    ),
  });
  await reconcileCancellation(database, { ...input, installmentIds });
  // A due date moved after the receipts may leave the ones that stand enough for the discount.
  await correctInterest(database, {
    items: await loadSettlementItems(database, installmentIds),
    staffUserId: input.staffUserId,
    now: new Date(),
  });
}

/** History from before interest was posted at all is left as it was recorded. */
const postsInterest = (item: SettlementItem): boolean =>
  item.adjustments.some((row) => row.type === "INTEREST" && !row.chargeOnly) ||
  item.allocations.length === 1;

/**
 * Leaves the installment as if the cancelled receipt had not been entered. False, with nothing
 * written, when a later receipt would then pass what is owed: that one is only corrected.
 */
async function enterAgain(
  database: FinanceDatabase,
  input: Reversal & { item: SettlementItem },
): Promise<boolean> {
  const { item, paymentAllocationIds, staffUserId } = input;
  const cancelled = item.allocations
    .filter((row) => paymentAllocationIds.includes(row.id))
    .map((row) => +row.paymentEntry.createdAt);
  if (cancelled.length === 0 || !postsInterest(item)) return false;
  const { item: after, misfits } = replaySettlement(item, {
    since: new Date(Math.min(...cancelled)),
  });
  if (misfits.length > 0) return false;
  await persistReplay(database, { before: item, after, staffUserId, now: new Date() });
  return true;
}

/** A refund may be dated before other receipts, which then found more owed than they were told. */
export async function settleRefund(database: FinanceDatabase, input: Holdings): Promise<void> {
  await dropEmptyHoldings(database, input);
  await linkEntries(database, input.installmentIds);
  const items = await loadSettlementItems(database, input.installmentIds);
  await reconcileLaterFacts(database, {
    ...input,
    installmentIds: items.filter((item) => listedBalanceCents(item) >= 0).map((item) => item.id),
  });
}

/** What held money above a charge is not a debt of its own once that money is gone. */
export async function dropEmptyHoldings(
  database: FinanceDatabase,
  { installmentIds, staffUserId }: Holdings,
): Promise<void> {
  const holdings = await database.installment.findMany({
    where: { id: { in: installmentIds }, excessOfId: { not: null } },
    select: { id: true },
  });
  if (holdings.length === 0) return;
  const items = await loadSettlementItems(
    database,
    holdings.map(({ id }) => id),
  );
  const empty = items.filter((item) => item.allocations.every((row) => netCents(row) === 0));
  const gone = { deletedAt: new Date(), updatedById: staffUserId };
  await database.installment.updateMany({
    where: { id: { in: empty.map(({ id }) => id) } },
    data: gone,
  });
  await database.order.updateMany({
    where: { id: { in: empty.map(({ orderId }) => orderId) } },
    data: gone,
  });
}

async function release(
  database: FinanceDatabase,
  input: {
    items: SettlementItem[];
    staffUserId: string;
    select: (item: SettlementItem, row: Adjustment) => boolean;
  },
): Promise<void> {
  const ids = input.items.flatMap((item) =>
    item.adjustments.filter((row) => input.select(item, row)).map((row) => row.id),
  );
  if (ids.length === 0) return;
  await database.installmentAdjustment.updateMany({
    where: { id: { in: ids } },
    data: { deletedAt: new Date(), updatedById: input.staffUserId },
  });
}

/**
 * The discount is only recorded when the receipts up to its date settle the installment; without
 * one of them it is no longer earned. A refund does not take it back: the payment was made.
 */
function isUnearnedDiscount(item: SettlementItem, row: Adjustment): boolean {
  if (!isPunctualityDiscount(row)) return false;
  const date = adjustmentDate(row);
  const cancelled = item.allocations.some(
    (entry) =>
      toDateOnlyString(entry.paymentEntry.date) <= date && standingCents(entry) < entry.amountCents,
  );
  if (!cancelled) return false;
  const history = settlementHistory(
    item,
    item.adjustments.filter((entry) => !isBackdatedCorrection(entry)),
  );
  return settlementCorrections({ ...history, refunds: [] }, date).balanceCents > 0;
}

/** Interest is kept while another receipt may have been worked out over it. */
const goesWithReceipt = (item: SettlementItem, role: NonNullable<Adjustment["role"]>): boolean =>
  CHOSEN_ON_RECEIPT.has(role) ||
  (role === "RECEIPT_INTEREST" && item.allocations.every((row) => !isStanding(row)));

/**
 * Fees, typed interest and waivers chosen on a receipt that no longer stands. When two receipts may
 * have made the entry, it stays as recorded until both are cancelled: only then is it certain. One
 * without any receipt is never taken out by a guess.
 */
const isCancelledCharge =
  (unlinked: AdjustmentOwners[]) =>
  (item: SettlementItem, row: Adjustment): boolean => {
    const { role, owners } = row.role
      ? { role: row.role, owners: [row.paymentAllocationId] }
      : (unlinked.find((entry) => entry.entryId === row.id) ?? { role: null, owners: [] });
    if (role === null || !goesWithReceipt(item, role)) return false;
    const receipts = item.allocations.filter((entry) => owners.includes(entry.id));
    return receipts.length > 0 && receipts.every((entry) => standingCents(entry) === 0);
  };
