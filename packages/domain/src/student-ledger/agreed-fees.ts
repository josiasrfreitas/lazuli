import {
  enrollmentOf,
  hasReceipt,
  monthlyInterest,
  openTuition,
  type Expected,
} from "./charges.js";
import { termsMovedSince, type RecordedLedger } from "./changes.js";
import { sameFacts } from "./same-facts.js";
import { termOf } from "./terms.js";
import type { Charge, LedgerFacts } from "./types.js";

const UNUSUAL_MONTH = 0.2;
/** A few days can turn into an absurd month; then only the late fee is offered as an agreement. */
export function agreeableInterest(
  base: number,
  { interest, days }: { interest: number; days: number },
): number | null {
  if (interest === 0) return 0;
  // Without the days it counts, nobody can say how much it is by the month.
  if (days <= 0) return null;
  const monthly = monthlyInterest(interest, days);
  return monthly <= base * UNUSUAL_MONTH ? monthly : null;
}

type Fees = { lateFee: number; interest: number };
export type AgreedFees = {
  lateFee: number;
  /** By the month. */
  interest: number;
  /** The interest typed says nothing sensible about a month, so it stays as it was agreed. */
  interestKept: boolean;
  /** Only what is another now; the rest of each installment is not even written again. */
  own: Partial<Fees>;
  /** The installments still to come that take them. */
  rows: Charge[];
};

/**
 * The late fee and the interest of a payment as what is agreed for the unpaid tuitions due from a
 * date on. Null when that says nothing new. It reaches only those with the price and the fees this
 * one had: another price or other fees were agreed apart. So was one negotiated or with money in.
 */
export function feesToAgree(
  ledger: LedgerFacts,
  {
    charge,
    reading,
    expected,
    from,
  }: { charge: Charge; reading: Fees; expected: Expected; from: string },
): AgreedFees | null {
  const enrollment = enrollmentOf(charge, ledger.enrollments);
  if (charge.kind !== "TUITION" || !enrollment?.agreed) return null;
  const agreedOf = (row: Charge): Fees => ({
    lateFee: termOf({ charge: row, enrollment }, "lateFee") ?? 0,
    interest: termOf({ charge: row, enrollment }, "interest") ?? 0,
  });
  const agreed = agreedOf(charge);
  // What came in as it was expected is the agreement itself, whatever the days round it to.
  const lateFee = reading.lateFee === expected.lateFee ? agreed.lateFee : reading.lateFee;
  const monthly =
    reading.interest === expected.interest
      ? agreed.interest
      : agreeableInterest(charge.cents, { interest: reading.interest, days: expected.days });
  const interest = monthly ?? agreed.interest;
  if (lateFee === agreed.lateFee && interest === agreed.interest) return null;
  // Nothing of both is letting go this time, not an agreement.
  if (lateFee + interest === 0) return null;
  const rows = openTuition(ledger.charges, enrollment.id).filter(
    (row) =>
      row.id !== charge.id &&
      row.due >= from &&
      !row.extended &&
      !hasReceipt(row) &&
      row.cents === charge.cents &&
      sameFacts(agreedOf(row), agreed),
  );
  if (rows.length === 0) return null;
  const own = {
    ...(lateFee !== agreed.lateFee && { lateFee }),
    ...(interest !== agreed.interest && { interest }),
  };
  return { lateFee, interest, interestKept: monthly === null, own, rows };
}

/** Written on each installment: the contract itself, and what is already late, stay as they are. */
export function withAgreedFees(charges: readonly Charge[], { rows, own }: AgreedFees): Charge[] {
  return charges.map((row) =>
    rows.some(({ id }) => id === row.id) ? { ...row, own: { ...row.own, ...own } } : row,
  );
}

const hasFees = (one: Charge, other: Charge): boolean =>
  one.own.lateFee === other.own.lateFee && one.own.interest === other.own.interest;

export type StandingFees = {
  /** Still exactly as the receipt left them, with what they had of their own before it. */
  back: Pick<Charge, "id" | "own">[];
  /** Changed since then, so nobody can tell what they would be without it. */
  kept: Charge[];
};
/** What the installments to come still have of the agreement made with a receipt. */
export function feesAgreedWith(
  ledger: RecordedLedger,
  { chargeId, receiptId }: { chargeId: string; receiptId: string | undefined },
): StandingFees {
  const holds = (row: Charge | null): boolean =>
    row?.receipts.some(({ id }) => id === receiptId) ?? false;
  // A correction keeps the receipt, so the agreement is in the change that brought it.
  const change = ledger.changes.findLast(
    ({ undone, charges }) =>
      !undone &&
      charges.some(({ id, before, after }) => id === chargeId && !holds(before) && holds(after)),
  );
  const standing: StandingFees = { back: [], kept: [] };
  for (const { id, before, after } of change?.charges ?? []) {
    const now = ledger.charges.find((row) => row.id === id);
    if (id === chargeId || !before || !after || !now || now.canceled) continue;
    if (hasFees(before, after) || hasFees(before, now)) continue;
    const hasMoved =
      !sameFacts(now, after) ||
      termsMovedSince(ledger, { change: change!, enrollmentId: now.enrollmentId ?? "" });
    if (hasMoved) standing.kept.push(now);
    else standing.back.push({ id, own: before.own });
  }
  return standing;
}

/** The installments as they were before that agreement, for a receipt that never came in. */
export function withoutAgreedFees<T extends LedgerFacts>(ledger: T, { back }: StandingFees): T {
  const own = new Map(back.map((row) => [row.id, row.own]));
  return {
    ...ledger,
    charges: ledger.charges.map((row) =>
      own.has(row.id) ? { ...row, own: own.get(row.id)! } : row,
    ),
  };
}
