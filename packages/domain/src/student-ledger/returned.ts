import type { SettlementPayment } from "../payment-settlement.js";
import { accountOf, balanceOf } from "./account.js";
import { forgiveCharges, isPaid } from "./charges.js";
import { editCharge, editMany } from "./edit.js";
import type { Charge, LedgerFacts } from "./types.js";

/** What becomes of a charge whose money was given back. */
export type Fate =
  | { do: "open" }
  /** Nothing of it is owed anymore. `bookKept` says that the student stays with the book. */
  | { do: "cancel"; bookKept?: boolean }
  /** Only this charge; late fee and interest so far stay owed, unless they are forgiven. */
  | { do: "due"; due: string; forgives: boolean };

/** The newest entries give up what is still open of them. */
function trimmed(rows: SettlementPayment[], open: number): [SettlementPayment[], number] {
  let left = open;
  const kept = rows.toReversed().map((row) => {
    const cents = Math.min(left, Math.max(0, row.amountCents));
    left -= cents;
    return { ...row, amountCents: row.amountCents - cents };
  });
  return [kept.toReversed().filter(({ amountCents }) => amountCents !== 0), left];
}

/**
 * Another receipt still stands, so what it paid stays paid and only the rest is called off. The
 * charge goes down to what was paid, and then what the delay cost after that was never owed.
 */
function withoutTheRest<T extends LedgerFacts>(
  ledger: T,
  { charge, today }: { charge: Charge; today: string },
): T {
  const { id, cents } = charge;
  const open = charge.settled?.pending ?? 0;
  const left = balanceOf(accountOf(ledger, charge)) - open;
  const lowered =
    left > 0 ? editCharge(ledger, { id, fields: { cents: cents - left }, today }).ledger : ledger;
  const row = lowered.charges.find((item) => item.id === id);
  if (!row?.settled?.pending) return lowered;
  const { history } = accountOf(lowered, row);
  const [postedInterest, rest] = trimmed(history.postedInterest, row.settled.pending);
  const [chargeAdjustments] = trimmed(history.chargeAdjustments, rest);
  const settled = { ...row.settled, pending: 0 };
  return {
    ...lowered,
    charges: lowered.charges.map((item) => (item.id === id ? { ...row, settled } : item)),
    timelines: { ...lowered.timelines, [id]: { ...history, postedInterest, chargeAdjustments } },
  };
}

/** The ledger after the refund, by the same functions that change a charge without one. */
export function withFate<T extends LedgerFacts>(
  ledger: T,
  input: { id: string; fate: Fate; today: string },
): T {
  const { id, fate, today } = input;
  const charge = ledger.charges.find((row) => row.id === id);
  if (!charge || fate.do === "open") return ledger;
  if (fate.do === "cancel") {
    if (isPaid(charge)) return withoutTheRest(ledger, { charge, today });
    const bookKept = fate.bookKept ? true : undefined;
    return editMany(ledger, { ids: [id], deed: { do: "cancel", bookKept }, today }).ledger;
  }
  const moved =
    fate.due === charge.due || fate.due === ""
      ? ledger
      : editCharge(ledger, { id, fields: { due: fate.due }, reach: "one", reading: "more", today })
          .ledger;
  const row = moved.charges.find((item) => item.id === id);
  return row && fate.forgives ? forgiveCharges(moved, { charge: row, today }) : moved;
}
