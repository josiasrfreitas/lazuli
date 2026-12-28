import { lastFactDate } from "../settlement-receipt.js";
import { accountOf } from "./account.js";
import { expectedOn, isPaid, takesMoney } from "./charges.js";
import type { EditedMany, KeptWhy } from "./edit.js";
import { withPaidAddition } from "./receipt.js";
import type { Charge, LedgerFacts } from "./types.js";

export type PaidMany<T> = EditedMany<T> & {
  /** All that comes in, as each receipt is recorded. */
  received: number;
  /** What the discount for paying on time takes off, or would. */
  punctual: number;
  /** The first and the last day that money comes in; null when none does. */
  span: Span | null;
};

/** The day of each one: its due date, or today when that is still to come. */
function dayFor(ledger: LedgerFacts, { charge, today }: { charge: Charge; today: string }): string {
  const due = charge.due < today ? charge.due : today;
  // Nothing comes in before what was already recorded about the charge.
  const last = lastFactDate(accountOf(ledger, charge).history);
  return last > due && last <= today ? last : due;
}

function whyKept(charge: Charge, owes: boolean): KeptWhy {
  if (charge.canceled) return "canceled";
  return owes && isPaid(charge) ? "partial" : "paid";
}
type Span = { from: string; to: string };
function spanWith(span: Span | null, on: string): Span {
  const { from, to } = span ?? { from: on, to: on };
  return { from: on < from ? on : from, to: on > to ? on : to };
}

/**
 * Several charges paid each on its own day, for what a payment of that day alone would suggest.
 * One that already has money keeps what it has: how much came in later is only known by hand.
 */
export function withPaidOnDue<T extends LedgerFacts>(
  ledger: T,
  input: {
    ids: readonly string[];
    today: string;
    /** Whether whoever paid on time took the discount for it. */
    takesDiscount: boolean;
    newId: (index: number) => string;
  },
): PaidMany<T> {
  const { ids, today, takesDiscount, newId } = input;
  const result: PaidMany<T> = {
    ledger,
    asked: [],
    surplus: 0,
    kept: [],
    received: 0,
    punctual: 0,
    span: null,
  };
  const rows = ledger.charges.filter(({ id }) => ids.includes(id));
  for (const [index, charge] of rows.entries()) {
    const owes = takesMoney(accountOf(ledger, charge));
    const on = dayFor(ledger, { charge, today });
    const { base, lateFee, interest, total } = expectedOn(accountOf(ledger, charge), on);
    const whole = base + lateFee + interest;
    const cents = takesDiscount ? total : whole;
    // One that was paid in part, or that no longer takes this money, stays as it is.
    const next =
      isPaid(charge) || !owes || cents <= 0
        ? result.ledger
        : withPaidAddition(result.ledger, {
            chargeId: charge.id,
            id: newId(index * 2),
            on,
            cents,
            method: null,
            apart: { id: newId(index * 2 + 1), description: "" },
          });
    if (next === result.ledger) {
      result.kept.push({ charge, why: whyKept(charge, owes) });
      continue;
    }
    result.ledger = next;
    result.span = spanWith(result.span, on);
    result.received += cents;
    result.punctual += whole - total;
  }
  return result;
}
