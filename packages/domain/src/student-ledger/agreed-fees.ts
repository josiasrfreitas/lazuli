import {
  baseOf,
  creditOf,
  enrollmentOf,
  hasReceipt,
  monthlyInterest,
  openTuition,
  type Expected,
} from "./charges.js";
import { termsMovedSince, type LedgerChange, type RecordedLedger } from "./changes.js";
import { sameFacts } from "./same-facts.js";
import { termOf } from "./terms.js";
import type { Charge, LedgerEnrollment, LedgerFacts, TermName } from "./types.js";

const UNUSUAL_MONTH = 0.1;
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
  /** The installments still to come that take them, already with them; the rest of each is as it was. */
  rows: Charge[];
};

/** Whether its fees are over the whole price: not over what credit or other money left of it. */
const isWhole = (charge: Charge): boolean =>
  !charge.extended && !hasReceipt(charge) && creditOf(charge) === 0;

const termsIn = (
  charge: Charge,
  enrollment: LedgerEnrollment,
): Fees & Record<"discount" | "punctuality", number> => {
  const centsOf = (name: TermName): number => termOf({ charge, enrollment }, name) ?? 0;
  return {
    lateFee: centsOf("lateFee"),
    interest: centsOf("interest"),
    discount: centsOf("discount"),
    punctuality: centsOf("punctuality"),
  };
};

type Payment = { charge: Charge; reading: Fees; expected: Expected };
/**
 * What was typed, by the month; null when it is what was agreed, or lets go of both this time.
 * `base` is what the interest runs over, and what its percentage is stored by.
 */
function askedBy(
  { reading, expected }: Payment,
  { agreed, base }: { agreed: Fees; base: number },
): (Fees & { interestKept: boolean }) | null {
  // What came in as it was expected is the agreement itself, whatever the days round it to.
  const lateFee = reading.lateFee === expected.lateFee ? agreed.lateFee : reading.lateFee;
  const monthly =
    reading.interest === expected.interest
      ? agreed.interest
      : agreeableInterest(base, { interest: reading.interest, days: expected.days });
  const interest = monthly ?? agreed.interest;
  const isAgreed = lateFee === agreed.lateFee && interest === agreed.interest;
  if (isAgreed || lateFee + interest === 0) return null;
  return { lateFee, interest, interestKept: monthly === null };
}

/**
 * The late fee and the interest of a payment as what is agreed for the unpaid tuitions due from a
 * date on. Null when that says nothing new. It reaches only those with the price and the terms this
 * one had: another price or other terms were agreed apart. So was one negotiated, or with money or
 * credit in.
 */
export function feesToAgree(
  ledger: LedgerFacts,
  { from, ...payment }: Payment & { from: string },
): AgreedFees | null {
  const { charge, expected } = payment;
  const enrollment = enrollmentOf(charge, ledger.enrollments);
  if (charge.kind !== "TUITION" || !enrollment?.agreed) return null;
  // In time there is no delay to agree on, even with late fee or interest written by hand.
  if (!expected.late || !isWhole(charge)) return null;
  const agreed = termsIn(charge, enrollment);
  const asked = askedBy(payment, { agreed, base: baseOf(charge, enrollment) });
  if (!asked) return null;
  const { lateFee, interest } = asked;
  const fees = {
    ...(lateFee !== agreed.lateFee && { lateFee }),
    ...(interest !== agreed.interest && { interest }),
  };
  const isAlike = (row: Charge): boolean =>
    row.cents === charge.cents && sameFacts(termsIn(row, enrollment), agreed);
  const rows = openTuition(ledger.charges, enrollment.id)
    .filter((row) => row.id !== charge.id && row.due >= from)
    .filter((row) => isWhole(row) && isAlike(row))
    .map((row) => ({ ...row, own: { ...row.own, ...fees } }));
  return rows.length === 0 ? null : { ...asked, rows };
}

/** Written on each installment: the contract itself, and what is already late, stay as they are. */
export function withAgreedFees(charges: readonly Charge[], { rows }: AgreedFees): Charge[] {
  const own = new Map(rows.map((row) => [row.id, row.own]));
  return charges.map((row) => (own.has(row.id) ? { ...row, own: own.get(row.id)! } : row));
}

const hasFees = (one: Charge, other: Charge): boolean =>
  one.own.lateFee === other.own.lateFee && one.own.interest === other.own.interest;

/** Whether that change gave it other fees, and they were not taken back since then. */
const stillHas = (now: Charge, { before, after }: { before: Charge; after: Charge }): boolean =>
  !now.canceled && !hasFees(before, after) && !hasFees(before, now);

export type StandingFees = {
  /** Still exactly as the receipt left them, with what they had of their own before it. */
  back: Pick<Charge, "id" | "own">[];
  /** Changed since then, so nobody can tell what they would be without it. */
  kept: Charge[];
};
/** A correction keeps the receipt, so what was agreed with it is in the change that brought it. */
function changeWith(
  { changes }: RecordedLedger,
  { chargeId, receiptId }: { chargeId: string; receiptId: string | undefined },
): LedgerChange | undefined {
  const holds = (row: Charge | null): boolean =>
    row?.receipts.some(({ id }) => id === receiptId) ?? false;
  return changes.findLast(
    ({ undone, charges }) =>
      !undone &&
      charges.some(({ id, before, after }) => id === chargeId && !holds(before) && holds(after)),
  );
}
/** What the installments to come still have of the agreement made with a receipt. */
export function feesAgreedWith(
  ledger: RecordedLedger,
  { chargeId, receiptId }: { chargeId: string; receiptId: string | undefined },
): StandingFees {
  const change = changeWith(ledger, { chargeId, receiptId });
  const standing: StandingFees = { back: [], kept: [] };
  if (!change) return standing;
  const others = change.charges.filter(({ id }) => id !== chargeId);
  for (const { id, before, after } of others) {
    const now = ledger.charges.find((row) => row.id === id);
    if (!before || !after || !now || !stillHas(now, { before, after })) continue;
    const isAsLeft =
      sameFacts(now, after) &&
      !termsMovedSince(ledger, { change, enrollmentId: now.enrollmentId ?? "" });
    if (isAsLeft) standing.back.push({ id, own: before.own });
    else standing.kept.push(now);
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
