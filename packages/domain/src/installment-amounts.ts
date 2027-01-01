const UNITS_PER_CENT = 1_000_000;
const PERCENT_UNITS = BigInt(UNITS_PER_CENT);
const HALF_CENT = BigInt(UNITS_PER_CENT / 2);
const CEILING_OFFSET = BigInt(UNITS_PER_CENT - 1);
const PERCENT_TO_UNITS = 10_000;

/** Percentages have at most four decimal places. Integer units avoid float-cent drift. */
function discountedUnits(amountCents: number, discountPct: number): bigint {
  const discountUnits = BigInt(Math.round(discountPct * PERCENT_TO_UNITS));
  return BigInt(amountCents) * (PERCENT_UNITS - discountUnits);
}

export function priceAfterDiscountCents(amountCents: number, discountPct: number): number {
  return Number((discountedUnits(amountCents, discountPct) + HALF_CENT) / PERCENT_UNITS);
}

/** The negotiation floor rounds a fractional cent up, even below half a cent. */
export function tuitionFloorCents(ceilingCents: number, discountPct: number): number {
  return Number((discountedUnits(ceilingCents, discountPct) + CEILING_OFFSET) / PERCENT_UNITS);
}

/**
 * What a contract agreed by its total keeps as its monthly amount: the average installment, rounded
 * down. Terms stored as a percentage are over it, and it is never what is charged.
 */
export const averageInstallment = (totalCents: number, count: number): number =>
  count > 0 ? Math.floor(totalCents / count) : 0;

/** Pure arithmetic for both validated plans and incomplete form previews. */
export function installmentAmounts(
  totalCents: number,
  count: number,
): {
  installmentCents: number;
  lastInstallmentCents: number;
} {
  const installmentCents = Math.floor(totalCents / count);
  return {
    installmentCents,
    lastInstallmentCents: totalCents - installmentCents * (count - 1),
  };
}

export function splitPrincipal(principalAmountCents: number, installmentCount: number): number[] {
  const { installmentCents, lastInstallmentCents } = installmentAmounts(
    principalAmountCents,
    installmentCount,
  );
  return Array.from({ length: installmentCount }, (_unused, index) =>
    index === installmentCount - 1 ? lastInstallmentCents : installmentCents,
  );
}
