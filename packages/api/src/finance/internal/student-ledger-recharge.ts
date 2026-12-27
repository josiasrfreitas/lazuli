import { sameFacts } from "@lazuli/domain/student-ledger";
import { reconcileLaterFacts } from "./settlement-corrections.js";
import { loadSettlementItems } from "./settlement-data.js";
import { persistReplay, replaySettlement } from "./settlement-replay.js";
import type { ChargePlan, LedgerContext } from "./student-ledger-context.js";
import { movesSplit } from "./student-ledger-facts.js";

const FIRST = new Date(0);

const keepsReceipts = ({ now, wanted, sent, targets }: ChargePlan): boolean =>
  Boolean(now?.settled && wanted?.settled) &&
  sent.length === 0 &&
  targets.length === 0 &&
  sameFacts(now?.receipts, wanted?.receipts);

/** Late fee and interest corrected by hand are of the receipt they came with; the charge is the same. */
const isTyped = ({ now, wanted }: ChargePlan): boolean =>
  movesSplit(now, wanted) && sameFacts({ ...now, settled: null }, { ...wanted, settled: null });

/** The same receipts, divided in another way because the charge itself is another. */
export function isRecharged(plan: ChargePlan): boolean {
  const { now, wanted } = plan;
  // A canceled one holds no money, so there is nothing to divide.
  if (wanted?.canceled) return false;
  if (isTyped(plan)) return false;
  return !wanted?.extended && keepsReceipts(plan) && !sameFacts(now?.settled, wanted?.settled);
}

/** Going back to an agreement made over receipts that stay; it charges them again by itself. */
export function isAgreedAgain({ reverting }: LedgerContext, plan: ChargePlan): boolean {
  const { now, wanted } = plan;
  const extended = wanted?.extended;
  if (!reverting || !extended || !keepsReceipts(plan)) return false;
  return !sameFacts(now?.extended, extended) && wanted.receipts.every(({ on }) => on < extended.on);
}

/** Enters every receipt of the charges again, in order, with what was chosen on each one. */
export async function replayReceipts(
  { database, actor, now }: LedgerContext,
  installmentIds: string[],
): Promise<void> {
  const staffUserId = actor.id;
  for (const before of await loadSettlementItems(database, installmentIds)) {
    const { item: after, misfits } = replaySettlement(before, { since: FIRST });
    if (misfits.length === 0) await persistReplay(database, { before, after, staffUserId, now });
  }
  await reconcileLaterFacts(database, { installmentIds, staffUserId });
}
