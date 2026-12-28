const PERCENT_PRECISION = 10_000;
const ROUNDING_DIVISOR = 2n;
const PERCENT = 100;

/** Rescission uses unpaid principal, never already received amounts or punctuality discounts. */
export function terminationFeeCents(openPrincipalCents: number, percentage: number): number {
  const rate = BigInt(Math.round(percentage * PERCENT_PRECISION));
  const divisor = 1_000_000n;
  return Number((BigInt(openPrincipalCents) * rate + divisor / ROUNDING_DIVISOR) / divisor);
}

/** The share of the unpaid principal that a fee typed in money stands for, to two decimals. */
export function terminationFeePct(openPrincipalCents: number, feeCents: number): number {
  if (openPrincipalCents === 0) return 0;
  return Math.round((feeCents * PERCENT * PERCENT) / openPrincipalCents) / PERCENT;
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
  feeCents: number;
  retainedChargesCents: number;
};

export type TerminationSettlement = {
  overdueIds: string[];
  /** Base of the fee: everything unpaid, whatever happens to it. */
  openPrincipalCents: number;
  keptPrincipalCents: number;
  waivedOverduePrincipalCents: number;
  releasedPrincipalCents: number;
  /** Late charges of the installments still charged, which the negotiation starts from. */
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
  return {
    overdueIds: overdue.map((line) => line.id),
    openPrincipalCents,
    keptPrincipalCents,
    waivedOverduePrincipalCents: overduePrincipalCents - keptPrincipalCents,
    releasedPrincipalCents: openPrincipalCents - overduePrincipalCents,
    keptChargesCents: kept.reduce((sum, line) => sum + line.chargesCents, 0),
    feeCents: terms.feeCents,
    totalCents: keptPrincipalCents + terms.retainedChargesCents + terms.feeCents,
  };
}

export type StudentSituation = {
  status: string;
  /** Another contract still in force. */
  otherContract: boolean;
  /** Classes the student is already set to start later. */
  upcomingEnrollments: number;
};

/**
 * The student leaves or pauses with the contract, unless something else keeps them at the school.
 * Null means the status stays as it is.
 */
export function studentStatusAfterTermination(
  situation: StudentSituation,
  terms: { kind: "WITHDRAWAL" | "PAUSE"; enrollmentsKept: number },
): "DROPPED" | "SUSPENDED" | null {
  const next = terms.kind === "PAUSE" ? "SUSPENDED" : "DROPPED";
  const stays =
    situation.otherContract || situation.upcomingEnrollments > 0 || terms.enrollmentsKept > 0;
  return stays || situation.status === "COMPLETED" || situation.status === next ? null : next;
}

function principal(lines: readonly TerminationDebt[]): number {
  return lines.reduce((sum, line) => sum + line.principalCents, 0);
}

export type EndedContractReversal = {
  /** `REFUND` gave the money back; `CANCELLATION` corrects a receipt that never happened. */
  kind: "REFUND" | "CANCELLATION";
  /** Civil dates, `YYYY-MM-DD`. */
  dueDate: string;
  effectiveDate: string;
  /** Staff chose not to charge what the receipt had not covered. */
  forgiven?: boolean | undefined;
};

/**
 * THE rule for payments taken back after a contract ended; nothing else decides it. Returned money
 * forgives its part of the tuition. A receipt that never happened leaves its part owed, but only
 * for tuition already due on the last day, since the ending released what fell due later.
 * Each part is judged alone, so the order of the reversals never matters.
 */
export function reversalChargesAgain(reversal: EndedContractReversal): boolean {
  return (
    reversal.kind === "CANCELLATION" &&
    reversal.dueDate <= reversal.effectiveDate &&
    !reversal.forgiven
  );
}
