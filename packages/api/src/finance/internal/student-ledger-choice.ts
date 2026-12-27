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

/** Everything a person can decide about a receipt that could explain what was previewed. */
function choicesFor(plan: ChargePlan): ReceiptChoice[] {
  const [now, wanted] = [settledOrNothing(plan.now), settledOrNothing(plan.wanted)];
  const charged = (side: typeof now): number => side.lateFee + side.interest + side.pending;
  const added = Math.max(0, charged(wanted) - charged(now));
  const agreed = termOf(plan.wanted!, plan.enrollment, "lateFee") ?? 0;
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

const NAMES = ["punctual", "lateFee", "interest", "forgiven", "pending"] as const;
/**
 * How the receipt has to be recorded to end as it was previewed, found by recording it with the
 * same function the page used. Null when no single choice explains it.
 */
export function chosenReceipt(plan: ChargePlan, now: Date): ChosenReceipt | null {
  const added = addedBy(plan);
  if (!added || added.own <= 0 || added.forgiven < 0) return null;
  const { receipt, own, forgiven, receipts, history } = added;
  const wanted = settledOrNothing(plan.wanted);
  // Money kept or sent somewhere else is not part of what stays on this charge.
  const kept = receipts.map((row) => ({
    ...row,
    cents: history.payments
      .filter(({ sourceId }) => sourceId === row.id)
      .reduce((sum, { amountCents }) => sum + amountCents, 0),
  }));
  for (const choice of choicesFor(plan)) {
    const request = {
      history,
      date: receipt.on,
      amountCents: own,
      choice,
      recordedAt: now.toISOString(),
    };
    const { priced } = fitReceipt(request);
    if (!priced || priced.quote.remainingCents < 0) continue;
    const after = recordReceipt(request, {
      priced,
      sourceId: receipt.id,
      forgivenCents: forgiven,
    });
    const found = settledFrom(after, kept);
    if (NAMES.every((name) => found[name] === wanted[name]))
      return { receipt, own, choice, forgiven };
  }
  return null;
}
