import {
  fitReceipt,
  recordReceipt,
  settledFrom,
  type ReceiptChoice,
  type SettlementHistory,
} from "@lazuli/domain";
import { termOf } from "@lazuli/domain/student-ledger";
import type { LedgerCharge } from "@lazuli/validators";
import type { ChargePlan } from "./student-ledger-context.js";
import { settledOrNothing } from "./student-ledger-funding.js";

export type ChosenReceipt = {
  receipt: LedgerCharge["receipts"][number];
  /** The part that stays on the charge. */
  own: number;
  choice: ReceiptChoice;
  forgiven: number;
};
type Added = Omit<ChosenReceipt, "choice"> & {
  receipts: LedgerCharge["receipts"];
  history: SettlementHistory;
};

/** The one receipt the plan adds to the ones on record, when that is all it does to them. */
function addedBy({ now, wanted, sent, targets, timeline }: ChargePlan): Added | null {
  if (!now || !wanted || !timeline) return null;
  const known = new Set(now.receipts.map(({ id }) => id));
  const [receipt, ...others] = wanted.receipts.filter(({ id }) => !known.has(id));
  if (!receipt || others.length > 0) return null;
  const given = (rows: ChargePlan["targets"]): number =>
    rows.reduce((sum, { cents }) => sum + cents, 0);
  return {
    receipt,
    own: receipt.cents - given(targets) + given(sent),
    forgiven: settledOrNothing(wanted).forgiven - settledOrNothing(now).forgiven,
    receipts: wanted.receipts,
    history: timeline,
  };
}

const unique = <T>(rows: T[]): T[] => [...new Set(rows)];

type Settled = ReturnType<typeof settledOrNothing>;
const chargedIn = ({ lateFee, interest, pending }: Settled): number => lateFee + interest + pending;

/** Everything a person can decide about a receipt that could explain what was previewed. */
function choicesFor(plan: ChargePlan): ReceiptChoice[] {
  const [now, wanted] = [settledOrNothing(plan.now), settledOrNothing(plan.wanted)];
  const added = Math.max(0, chargedIn(wanted) - chargedIn(now));
  const agreed = termOf({ charge: plan.wanted!, enrollment: plan.enrollment }, "lateFee") ?? 0;
  const fees = unique([0, Math.max(0, wanted.lateFee - now.lateFee), agreed]);
  const grants = wanted.punctual > now.punctual ? [false, true] : [false];
  return grants.flatMap((grantsPunctuality) =>
    fees.flatMap((lateFeeCents) => [
      ...unique([undefined, 0, Math.max(0, added - lateFeeCents)]).map((interestCents) => ({
        lateFeeCents,
        interestCents,
        grantsPunctuality,
      })),
      { lateFeeCents, grantsPunctuality, forgivesCharges: true },
    ]),
  );
}

/** How the charge ends when the receipt is recorded with this choice; null when it does not fit. */
function settledWith(added: Added, input: { choice: ReceiptChoice; now: Date }): Settled | null {
  const { receipt, own, forgiven, receipts, history } = added;
  const request = {
    history,
    date: receipt.on,
    amountCents: own,
    choice: input.choice,
    recordedAt: input.now.toISOString(),
  };
  const { priced } = fitReceipt(request);
  if (!priced || priced.quote.remainingCents < 0) return null;
  const after = recordReceipt(request, {
    priced,
    sourceId: receipt.id,
    forgivenCents: forgiven,
  });
  // Money kept or sent somewhere else is not part of what stays on this charge.
  const kept = receipts.map((row) => ({
    ...row,
    cents: history.payments
      .filter(({ sourceId }) => sourceId === row.id)
      .reduce((sum, { amountCents }) => sum + amountCents, 0),
  }));
  return settledFrom(after, kept);
}

const NAMES = ["punctual", "lateFee", "interest", "forgiven", "pending"] as const;
/** An agreement charges interest too, so typed interest is corrected by what it leaves over. */
const CORRECTIONS = 2;
const sameSettled = (left: Settled, right: Settled): boolean =>
  NAMES.every((name) => left[name] === right[name]);

/** The same choice with the typed interest moved by what it left over; null when nothing changes. */
function withInterest(choice: ReceiptChoice, leftOver: number): ReceiptChoice | null {
  if (choice.interestCents === undefined || leftOver === 0) return null;
  const interestCents = choice.interestCents + leftOver;
  return interestCents > 0 ? { ...choice, interestCents } : null;
}

/**
 * How the receipt has to be recorded to end as it was previewed, found by recording it with the
 * same function the page used. Null when no single choice explains it.
 */
export function chosenReceipt(plan: ChargePlan, now: Date): ChosenReceipt | null {
  const added = addedBy(plan);
  if (!added || added.own <= 0 || added.forgiven < 0) return null;
  const { receipt, own, forgiven } = added;
  const wanted = settledOrNothing(plan.wanted);
  const tried = choicesFor(plan).map((choice) => ({ choice, corrected: 0 }));
  for (const { choice, corrected } of tried) {
    const found = settledWith(added, { choice, now });
    if (!found) continue;
    if (sameSettled(found, wanted)) return { receipt, own, choice, forgiven };
    if (corrected === CORRECTIONS) continue;
    const moved = withInterest(choice, chargedIn(wanted) - chargedIn(found));
    if (moved) tried.push({ choice: moved, corrected: corrected + 1 });
  }
  return null;
}
