import { sameFacts } from "@lazuli/domain/student-ledger";
import { reconcileLaterFacts } from "./settlement-corrections.js";
import { loadSettlementItems } from "./settlement-data.js";
import { persistReplay, replaySettlement } from "./settlement-replay.js";
import type { ChargePlan, LedgerContext } from "./student-ledger-context.js";

const FIRST = new Date(0);

/** The same receipts, divided in another way because the charge itself is another. */
export function isRecharged({ now, wanted, sent, targets }: ChargePlan): boolean {
  if (!now?.settled || !wanted?.settled || wanted.extended) return false;
  if (sent.length > 0 || targets.length > 0) return false;
  return sameFacts(now.receipts, wanted.receipts) && !sameFacts(now.settled, wanted.settled);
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
