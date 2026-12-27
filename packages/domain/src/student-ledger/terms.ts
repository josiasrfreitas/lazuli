import {
  NO_TERMS,
  TERM_NAMES,
  type Charge,
  type LedgerEnrollment,
  type LedgerTerms,
  type TermName,
  type TermRule,
} from "./types.js";

/** From when a change of terms applies; `null` reaches the installments already overdue too. */
export type TermStart = string | null;

export function termsAt(enrollment: LedgerEnrollment, due: string): LedgerTerms {
  return enrollment.rules.findLast(({ from }) => from === null || from <= due)?.terms ?? NO_TERMS;
}
/** What a new installment would receive today: the last agreement. */
export function currentTerms(enrollment: LedgerEnrollment): LedgerTerms {
  return enrollment.rules.at(-1)?.terms ?? NO_TERMS;
}

/** Terms are about tuition, and a past record never adds a late fee or interest by itself. */
export function termOf(
  charge: Charge,
  enrollment: LedgerEnrollment | undefined,
  name: TermName,
): number | null {
  const own = charge.own[name];
  if (own !== undefined) return own;
  const automatic = name === "lateFee" || name === "interest";
  if (!enrollment || charge.kind !== "TUITION" || (charge.past && automatic)) return null;
  return termsAt(enrollment, charge.due)[name];
}

/** Two rules in a row that say the same are one. */
function tidy(rules: readonly TermRule[]): TermRule[] {
  return rules.filter((rule, index) => {
    const previous = rules[index - 1];
    return !previous || TERM_NAMES.some((name) => previous.terms[name] !== rule.terms[name]);
  });
}

/** The new agreement never rewrites what came before the date it starts to apply. */
export function withTerms(
  enrollment: LedgerEnrollment,
  terms: LedgerTerms,
  from: TermStart,
): LedgerEnrollment {
  if (from === null) return { ...enrollment, rules: [{ from: null, terms }] };
  const kept = enrollment.rules.filter((rule) => rule.from === null || rule.from < from);
  return { ...enrollment, rules: tidy([...kept, { from, terms }]) };
}

/** One term changes from a date on; what was agreed about the others stays, period by period. */
export function withTermFrom(
  enrollment: LedgerEnrollment,
  { name, cents, from }: { name: TermName; cents: number | null; from: string },
): LedgerEnrollment {
  const apply = (terms: LedgerTerms): LedgerTerms => ({ ...terms, [name]: cents });
  const before = enrollment.rules.filter((rule) => rule.from === null || rule.from < from);
  const later = enrollment.rules.filter((rule) => rule.from !== null && rule.from > from);
  return {
    ...enrollment,
    rules: tidy([
      ...before,
      { from, terms: apply(termsAt(enrollment, from)) },
      ...later.map((rule) => ({ ...rule, terms: apply(rule.terms) })),
    ]),
  };
}

/**
 * A new tuition reaches the unpaid installments that still had an old one, inside the chosen
 * period. A paid installment keeps the amount it was settled with.
 */
export function withMonthly(
  charges: readonly Charge[],
  change: { enrollment: LedgerEnrollment; monthly: number; from: TermStart },
): Charge[] {
  const { enrollment, monthly, from } = change;
  const known = new Set([enrollment.monthly, ...enrollment.former]);
  return charges.map((charge) => {
    const reached =
      charge.enrollmentId === enrollment.id &&
      charge.kind === "TUITION" &&
      !charge.canceled &&
      charge.receipts.length === 0 &&
      known.has(charge.cents) &&
      (from === null || charge.due >= from);
    return reached ? { ...charge, cents: monthly } : charge;
  });
}
