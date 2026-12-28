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
  /** What does not fit. */
  asked: number;
};

/**
 * The term that does not fit in an amount, which cannot be recorded with it. Interest and the
 * discount for paying on time are parts of what the fixed one leaves; when it takes everything
 * nothing is charged, and they stay as they are over the whole amount.
 */
export function unfitTerm(cents: number, terms: LedgerTerms): Unfit | null {
  const discount = terms.discount ?? 0;
  if (discount > cents) return { term: "discount", cents, both: false, asked: discount };
  const left = cents - discount || cents;
  const both = left < cents;
  const punctuality = terms.punctuality ?? 0;
  if (punctuality > left)
    return { term: "punctuality", cents, both, asked: punctuality + (both ? discount : 0) };
  const interest = terms.interest ?? 0;
  return interest > left ? { term: "interest", cents: left, both, asked: interest } : null;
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

export type UnfitCharge = Unfit & {
  charge: Charge;
  /** All of it comes from the enrollment, and not from this charge. */
  agreed: boolean;
};
/**
 * The first charge a panel proposes with a term that does not fit. One left as it was is not
 * judged, nor is one still without an amount.
 */
export function unfitCharge(before: LedgerFacts, next: LedgerFacts): UnfitCharge | null {
  const known = new Map(before.charges.map((charge) => [charge.id, charge]));
  for (const charge of next.charges) {
    const was = known.get(charge.id);
    if (was === charge || charge.canceled || charge.cents <= 0) continue;
    const terms = termsOf(next, charge);
    if (was?.cents === charge.cents && sameFacts(termsOf(before, was), terms)) continue;
    const unfit = unfitTerm(charge.cents, terms);
    if (!unfit) continue;
    const names = unfit.both ? (["discount", unfit.term] as const) : [unfit.term];
    return { ...unfit, charge, agreed: names.every((name) => charge.own[name] === undefined) };
  }
  return null;
}
