import { priceAfterDiscountCents } from "./monthly-contract.js";
import {
  accrueInterest,
  applyHistoricalFact,
  initialAccrual,
  onTimeWithoutCharges,
  orderedFacts,
  paidCents,
  recordedAdjustments,
  roundedInterest,
  type SettlementInput,
} from "./payment-settlement.js";

export type SettlementCorrections = {
  /** Zero or negative: interest on the books beyond what the dated history accrued. */
  interestCents: number;
  /** Positive: forgiveness beyond the charges that were still open on its date. */
  reductions: { date: string; amountCents: number }[];
  /** What is owed on the books once corrected; negative means money left over. */
  balanceCents: number;
};

/**
 * What the books need after a payment dated before facts already recorded. Those facts were worked
 * out without the payment: an agreement may have posted interest that never accrued, or forgiven
 * charges that the payment had already covered. Replaying the dated history finds both.
 */
export function settlementCorrections(input: SettlementInput): SettlementCorrections {
  const reductions: SettlementCorrections["reductions"] = [];
  let state = initialAccrual(input);
  const facts = orderedFacts(input);
  for (const [index, fact] of facts.entries()) {
    state = applyHistoricalFact({ state, fact, terms: input.terms });
    const next = facts[index + 1];
    // Fees and forgiveness of one day are weighed together, whatever order they were recorded in.
    if (fact.kind !== "charge" || (next?.kind === "charge" && next.date === fact.date)) continue;
    const excess = state.paidInterest - roundedInterest(state.interest) - state.charges;
    if (excess <= 0) continue;
    state = { ...state, charges: state.charges + excess };
    reductions.push({ date: fact.date, amountCents: excess });
  }
  const accrued = roundedInterest(
    state.interest +
      accrueInterest({
        terms: { ...input.terms, dueDate: state.dueDate },
        from: state.date,
        through: input.effectiveDate,
        principalCents: state.principal,
      }),
  );
  const excessInterestCents = Math.max(0, input.postedInterestCents - accrued);
  const recordedCents = input.nominalCents + recordedAdjustments(input) - paidCents(input);
  return {
    interestCents: excessInterestCents === 0 ? 0 : -excessInterestCents,
    reductions,
    balanceCents: reductions.reduce(
      (sum, row) => sum + row.amountCents,
      recordedCents - excessInterestCents,
    ),
  };
}

/**
 * The punctuality discount completed by receipts entered out of order: together they reach the
 * discounted price by the due date, though the one recorded last is not the one that completed it.
 */
export function completedDiscountCents(input: SettlementInput): number {
  const discounted = priceAfterDiscountCents(input.nominalCents, input.terms.discountPct);
  return onTimeWithoutCharges(input) && paidCents(input) >= discounted
    ? input.nominalCents - discounted
    : 0;
}
