const PERCENT_UNITS = 1_000_000n;
const PERCENT_TO_UNITS = 10_000;

/** Percentages have at most four decimal places. Integer units avoid float-cent drift. */
function discountedUnits(amountCents: number, discountPct: number): bigint {
  const discountUnits = BigInt(Math.round(discountPct * PERCENT_TO_UNITS));
  return BigInt(amountCents) * (PERCENT_UNITS - discountUnits);
}

export function priceAfterDiscountCents(amountCents: number, discountPct: number): number {
  return Number((discountedUnits(amountCents, discountPct) + PERCENT_UNITS / 2n) / PERCENT_UNITS);
}

/** The negotiation floor rounds a fractional cent up, even below half a cent. */
export function tuitionFloorCents(ceilingCents: number, discountPct: number): number {
  return Number((discountedUnits(ceilingCents, discountPct) + PERCENT_UNITS - 1n) / PERCENT_UNITS);
}

/**
 * What a contract agreed by its total keeps as its monthly amount: the average installment, rounded
 * down. Terms stored as a percentage are over it, and it is never what is charged.
 */
export const averageInstallment = (totalCents: number, count: number): number =>
  count > 0 ? Math.floor(totalCents / count) : 0;

export function splitPrincipal(principalAmountCents: number, installmentCount: number): number[] {
  const baseAmount = Math.floor(principalAmountCents / installmentCount);
  const remainder = principalAmountCents - baseAmount * installmentCount;

  return Array.from({ length: installmentCount }, (_unused, index) =>
    index === installmentCount - 1 ? baseAmount + remainder : baseAmount,
  );
}
