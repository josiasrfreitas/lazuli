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
