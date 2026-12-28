import {
  changesBetween,
  type Charge,
  type LedgerFacts,
  type Receipt,
} from "@lazuli/domain/student-ledger";
import copyPt from "../../../i18n/pt";

type Refund = { receiptId: string; cents?: number | undefined };
/** What a save was about to do, over what the page had read. */
export type Attempt = { before: LedgerFacts; next: LedgerFacts; refunds: readonly Refund[] };

const totalOf = ({ receipts }: Charge): number =>
  receipts.reduce((sum, { cents }) => sum + cents, 0);
const newIn = (row: Charge, known: Charge): Receipt[] =>
  row.receipts.filter(({ id }) => known.receipts.every((receipt) => receipt.id !== id));

function wasRefunded({ before, refunds }: Attempt, now: LedgerFacts): boolean {
  const heldIn = ({ charges }: LedgerFacts, id: string): number =>
    charges.flatMap(({ receipts }) => receipts).find((row) => row.id === id)?.cents ?? 0;
  return refunds.every(({ receiptId, cents }) => {
    const held = heldIn(before, receiptId);
    return held > 0 && heldIn(now, receiptId) <= held - (cents ?? held);
  });
}

type Told = { text: string; done: boolean };
/** What one charge was about to go through, and whether it already did. Null for anything else. */
function toldOf(
  was: Charge,
  { wanted, now }: { wanted: Charge | null; now: Charge | undefined },
): Told | null {
  if (!wanted) return { text: copyPt.ledgerAlreadyRemoved, done: !now };
  if (wanted.canceled && !was.canceled)
    return { text: copyPt.ledgerAlreadyCanceled, done: now?.canceled === true };
  if (newIn(wanted, was).length > 0)
    return {
      text: copyPt.ledgerReceivedElsewhere,
      done: now !== undefined && newIn(now, was).length > 0 && totalOf(now) >= totalOf(wanted),
    };
  const taken = newIn(was, wanted);
  if (taken.length === 0) return null;
  return {
    text: copyPt.ledgerAlreadyWithdrawn,
    done: taken.every(({ id }) => !now?.receipts.some((receipt) => receipt.id === id)),
  };
}

/**
 * The very same thing was done on another screen in the meantime: said as it is, because asking to
 * save again would record it twice, or the opposite of it. Null when something else changed.
 */
export function alreadyDone(attempt: Attempt, now: LedgerFacts): string | null {
  if (attempt.refunds.length > 0)
    return wasRefunded(attempt, now) ? copyPt.ledgerAlreadyRefunded : null;
  const told = changesBetween(attempt.before, attempt.next).charges.flatMap(({ id, after }) => {
    const was = attempt.before.charges.find((row) => row.id === id);
    const one =
      was && toldOf(was, { wanted: after, now: now.charges.find((row) => row.id === id) });
    return one ? [one] : [];
  });
  return told.length > 0 && told.every(({ done }) => done) ? (told[0]?.text ?? null) : null;
}
