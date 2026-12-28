import {
  sameFacts,
  termOf,
  type LedgerFacts,
  type LedgerTerms,
} from "@lazuli/domain/student-ledger";

type Charge = LedgerFacts["charges"][number];
export type Unfit = {
  term: "discount" | "punctuality" | "interest";
  /** What it would have to fit in. */
  cents: number;
  /** The fixed discount is part of why. */
  both: boolean;
};

/**
 * The term that does not fit in an amount, which cannot be recorded with it. Interest and the
 * discount for paying on time are parts of what the fixed one leaves; when it takes everything
 * nothing is charged, and they stay as they are over the whole amount.
 */
export function unfitTerm(cents: number, terms: LedgerTerms): Unfit | null {
  const discount = terms.discount ?? 0;
  if (discount > cents) return { term: "discount", cents, both: false };
  const left = cents - discount || cents;
  const both = left < cents;
  if ((terms.punctuality ?? 0) > left) return { term: "punctuality", cents, both };
  return (terms.interest ?? 0) > left ? { term: "interest", cents: left, both } : null;
}

function termsOf({ enrollments }: LedgerFacts, charge: Charge): LedgerTerms {
  const source = { charge, enrollment: enrollments.find(({ id }) => id === charge.enrollmentId) };
  return {
    lateFee: termOf(source, "lateFee"),
    interest: termOf(source, "interest"),
    punctuality: termOf(source, "punctuality"),
    discount: termOf(source, "discount"),
  };
}

export type UnfitCharge = Unfit & { charge: Charge };
/** The first charge a panel proposes with a term that does not fit; one left as it was is not judged. */
export function unfitCharge(before: LedgerFacts, next: LedgerFacts): UnfitCharge | null {
  const known = new Map(before.charges.map((charge) => [charge.id, charge]));
  for (const charge of next.charges) {
    const was = known.get(charge.id);
    if (was === charge || charge.canceled) continue;
    const terms = termsOf(next, charge);
    if (was?.cents === charge.cents && sameFacts(termsOf(before, was), terms)) continue;
    const unfit = unfitTerm(charge.cents, terms);
    if (unfit) return { ...unfit, charge };
  }
  return null;
}
