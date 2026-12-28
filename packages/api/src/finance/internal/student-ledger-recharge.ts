import { sameFacts } from "@lazuli/domain/student-ledger";
import type { LedgerCharge } from "@lazuli/validators";
import { reconcileLaterFacts } from "./settlement-corrections.js";
import { loadSettlementItems } from "./settlement-data.js";
import { persistReplay, replaySettlement } from "./settlement-replay.js";
import { ofReceipts } from "./student-ledger-cancel.js";
import type { ChargePlan, LedgerContext } from "./student-ledger-context.js";
import { movesSplit } from "./student-ledger-facts.js";

const FIRST = new Date(0);

type Receipts = LedgerCharge["receipts"];
const plainReceipts = (receipts: Receipts = []): object[] =>
  receipts.map(({ uncounted: _uncounted, ...row }) => row);
const uncountedIn = (receipts: Receipts = []): object[] =>
  receipts.map(({ id, uncounted = 0 }) => ({ id, uncounted }));

const keepsReceipts = ({ now, wanted, sent, targets }: ChargePlan): boolean =>
  Boolean(now?.settled && wanted?.settled) &&
  sent.length === 0 &&
  targets.length === 0 &&
  sameFacts(plainReceipts(now?.receipts), plainReceipts(wanted?.receipts));

const withoutSplit = (charge: LedgerCharge | null): object => ({ ...charge, settled: null });

const sameDivision = (now: LedgerCharge | null, wanted: LedgerCharge | null): boolean =>
  sameFacts(now?.settled, wanted?.settled) &&
  sameFacts(uncountedIn(now?.receipts), uncountedIn(wanted?.receipts));

/** The same receipts, divided in another way because the charge itself is another. */
export function isRecharged(plan: ChargePlan): boolean {
  const { now, wanted } = plan;
  if (wanted?.extended || !keepsReceipts(plan)) return false;
  // Only told apart in another way by hand: the receipt is entered again as it was typed.
  if (movesSplit(now, wanted) && sameFacts(withoutSplit(now), withoutSplit(wanted))) return false;
  return !sameDivision(now, wanted);
}

/** Going back to an agreement made over receipts that stay; it charges them again by itself. */
export function isAgreedAgain({ reverting }: LedgerContext, plan: ChargePlan): boolean {
  const { now, wanted } = plan;
  const extended = wanted?.extended;
  if (!reverting || !extended || !keepsReceipts(plan)) return false;
  return !sameFacts(now?.extended, extended) && wanted.receipts.every(({ on }) => on < extended.on);
}

type Side = { charges: LedgerCharge[] };
type Uncounted = { chargeId: string; receiptId: string; cents: number };

/** Receipts with more to leave out than now, or with some of it to count again. */
function uncountedChange(now: Side, wanted: Side): Uncounted[] {
  const known = new Map(now.charges.map((row) => [row.id, row.receipts]));
  return wanted.charges.flatMap(({ id: chargeId, receipts }) =>
    receipts.flatMap(({ id: receiptId, uncounted = 0 }) => {
      const before = known.get(chargeId)?.find(({ id }) => id === receiptId);
      const cents = uncounted - (before?.uncounted ?? 0);
      return before && cents !== 0 ? [{ chargeId, receiptId, cents }] : [];
    }),
  );
}

const CORRECTIONS = ["BACKDATED_INTEREST", "BACKDATED_FORGIVENESS"] as const;
const CHOICES = [
  "RECEIPT_LATE_FEE",
  "RECEIPT_TYPED_INTEREST",
  "RECEIPT_REPLACED_INTEREST",
] as const;
type Entries = { allocationId: string; onlyChoices: boolean };

/** What receipts had left on the books and a corrected date took off, each as it was the last time. */
async function restoreEntries(
  { database, actor }: LedgerContext,
  { allocationId, onlyChoices }: Entries,
): Promise<void> {
  const rows = await database.installmentAdjustment.findMany({
    where: {
      paymentAllocationId: allocationId,
      deletedAt: {},
      role: onlyChoices ? { in: [...CHOICES] } : { notIn: [...CORRECTIONS] },
    },
    select: { id: true, role: true, deletedAt: true },
  });
  const ids = [...new Set(rows.map(({ role }) => role))].flatMap((role) => {
    const same = rows.filter((row) => row.role === role);
    if (same.some(({ deletedAt }) => deletedAt === null)) return [];
    const last = Math.max(...same.map(({ deletedAt }) => Number(deletedAt)));
    return same.filter(({ deletedAt }) => Number(deletedAt) === last).map(({ id }) => id);
  });
  await database.installmentAdjustment.updateMany({
    where: { id: { in: ids }, deletedAt: {} },
    data: { deletedAt: null, updatedById: actor.id },
  });
}

type Removed = { id: string; deletedAt: Date | null };
/** What the receipts of these charges had on the books, taken off in the instant they were removed. */
export async function returnEntries(
  { database, actor }: LedgerContext,
  removed: Removed[],
): Promise<void> {
  for (const { id: installmentId, deletedAt } of removed)
    if (deletedAt)
      await database.installmentAdjustment.updateMany({
        where: { installmentId, paymentAllocationId: { not: null }, deletedAt },
        data: { deletedAt: null, updatedById: actor.id },
      });
}

async function leaveOutOne(context: LedgerContext, change: Uncounted): Promise<void> {
  const { database, actor, now: clock } = context;
  const { cents, ...receipt } = change;
  const isOut = cents > 0;
  const lines = await database.paymentReversalAllocation.findMany({
    where: {
      leftOut: !isOut,
      deletedAt: null,
      reversal: { kind: "REFUND", deletedAt: null },
      allocation: { AND: [ofReceipts([receipt]), { creditFromId: null }] },
    },
    orderBy: { createdAt: isOut ? "asc" : "desc" },
    include: { allocation: { select: { amountCents: true } } },
  });
  let left = Math.abs(cents);
  const chosen = lines.filter((line) => {
    if (left < line.amountCents) return false;
    left -= line.amountCents;
    return true;
  });
  await database.paymentReversalAllocation.updateMany({
    where: { id: { in: chosen.map(({ id }) => id) } },
    data: { leftOut: isOut },
  });
  for (const allocationId of new Set(chosen.map((line) => line.paymentAllocationId))) {
    if (!isOut) {
      await restoreEntries(context, { allocationId, onlyChoices: false });
      continue;
    }
    const all = await database.paymentReversalAllocation.findMany({
      where: {
        paymentAllocationId: allocationId,
        leftOut: true,
        deletedAt: null,
        reversal: { deletedAt: null },
      },
      select: { amountCents: true, allocation: { select: { amountCents: true } } },
    });
    const out = all.reduce((sum, line) => sum + line.amountCents, 0);
    if (out === all[0]?.allocation.amountCents)
      await database.installmentAdjustment.updateMany({
        where: { paymentAllocationId: allocationId },
        data: { deletedAt: clock, updatedById: actor.id },
      });
  }
}

/**
 * Money given back before a wrong due date was corrected stops counting, and counts again when
 * the correction is undone. Says whether anything changed.
 */
export async function writeUncounted(
  context: LedgerContext,
  { sides, way }: { sides: { now: Side; wanted: Side }[]; way: "OUT" | "BACK" },
): Promise<boolean> {
  const changes = sides
    .flatMap(({ now, wanted }) => uncountedChange(now, wanted))
    .filter(({ cents }) => cents > 0 === (way === "OUT"));
  for (const change of changes) await leaveOutOne(context, change);
  return changes.length > 0;
}

/** Enters every receipt of the charges again, in order, with what was chosen on each one. */
export async function replayReceipts(
  context: LedgerContext,
  { ids, isRedated }: { ids: string[]; isRedated: boolean },
): Promise<void> {
  const { database, actor, now, reverting } = context;
  const staffUserId = actor.id;
  if (reverting && isRedated)
    for (const { id } of await database.paymentAllocation.findMany({
      where: { installmentId: { in: ids } },
      select: { id: true },
    }))
      await restoreEntries(context, { allocationId: id, onlyChoices: true });
  for (const before of await loadSettlementItems(database, ids)) {
    const { item: after, misfits } = replaySettlement(before, { since: FIRST, isRedated });
    if (misfits.length === 0) await persistReplay(database, { before, after, staffUserId, now });
  }
  await reconcileLaterFacts(database, { installmentIds: ids, staffUserId });
}
