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
