const PERCENT_PRECISION = 10_000;
const ROUNDING_DIVISOR = 2n;

/** Rescission uses unpaid principal, never already received amounts or punctuality discounts. */
export function terminationFeeCents(openPrincipalCents: number, percentage: number): number {
  const rate = BigInt(Math.round(percentage * PERCENT_PRECISION));
  const divisor = 1_000_000n;
  return Number((BigInt(openPrincipalCents) * rate + divisor / ROUNDING_DIVISOR) / divisor);
}

export type TerminationDebt = {
  id: string;
  /** Civil date, `YYYY-MM-DD`. */
  dueDate: string;
  principalCents: number;
  chargesCents: number;
};

export type TerminationTerms = {
  effectiveDate: string;
  /** Overdue installments forgiven instead of carried into the settlement. */
  waivedIds: readonly string[];
  feePct: number;
  retainedChargesCents: number;
};

export type TerminationSettlement = {
  overdueIds: string[];
  /** Base of the fee: everything unpaid, whatever happens to it. */
  openPrincipalCents: number;
  keptPrincipalCents: number;
  waivedOverduePrincipalCents: number;
  releasedPrincipalCents: number;
  /** Ceiling of the negotiated charges: those of the installments still charged. */
  keptChargesCents: number;
  feeCents: number;
  totalCents: number;
};

/** Tuition due after the effective date is released; overdue tuition is kept unless waived. */
export function terminationSettlement(
  lines: readonly TerminationDebt[],
  terms: TerminationTerms,
): TerminationSettlement {
  const overdue = lines.filter((line) => line.dueDate <= terms.effectiveDate);
  const kept = overdue.filter((line) => !terms.waivedIds.includes(line.id));
  const openPrincipalCents = principal(lines);
  const overduePrincipalCents = principal(overdue);
  const keptPrincipalCents = principal(kept);
  const feeCents = terminationFeeCents(openPrincipalCents, terms.feePct);
  return {
    overdueIds: overdue.map((line) => line.id),
    openPrincipalCents,
    keptPrincipalCents,
    waivedOverduePrincipalCents: overduePrincipalCents - keptPrincipalCents,
    releasedPrincipalCents: openPrincipalCents - overduePrincipalCents,
    keptChargesCents: kept.reduce((sum, line) => sum + line.chargesCents, 0),
    feeCents,
    totalCents: keptPrincipalCents + terms.retainedChargesCents + feeCents,
  };
}

function principal(lines: readonly TerminationDebt[]): number {
  return lines.reduce((sum, line) => sum + line.principalCents, 0);
}
