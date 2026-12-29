import {
  enrollmentOf,
  hasReceipt,
  monthlyInterest,
  openTuition,
  type Expected,
} from "./charges.js";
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
  /** The installments still to come that take them. */
  rows: Charge[];
};

/**
 * The late fee and the interest of a payment as what is agreed for the unpaid tuitions due from a
 * date on. Null when that says nothing new. One that was negotiated or has money in keeps its own.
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
  const rows = openTuition(ledger.charges, enrollment.id).filter((row) => {
    if (row.id === charge.id || row.due < from || row.extended || hasReceipt(row)) return false;
    const own = agreedOf(row);
    const isNew = own.lateFee !== lateFee || own.interest !== interest;
    return isNew && interest <= row.cents * UNUSUAL_MONTH;
  });
  return rows.length > 0 ? { lateFee, interest, interestKept: monthly === null, rows } : null;
}

/** Written on each installment: the contract itself, and what is already late, stay as they are. */
export function withAgreedFees(
  charges: readonly Charge[],
  { rows, lateFee, interest }: AgreedFees,
): Charge[] {
  return charges.map((row) =>
    rows.some(({ id }) => id === row.id) ? { ...row, own: { ...row.own, lateFee, interest } } : row,
  );
}
