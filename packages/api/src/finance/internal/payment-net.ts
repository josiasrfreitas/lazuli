type Reversible = {
  amountCents: number;
  reversals: ReadonlyArray<{ amountCents: number }>;
};

/** What is left of a receipt after its cancellations and refunds, whatever their dates. */
export function remainingAllocationCents(row: Reversible): number {
  return (
    row.amountCents - row.reversals.reduce((total, reversal) => total + reversal.amountCents, 0)
  );
}

/** What an installment still holds, over all of its receipts. */
export function heldCents(allocations: readonly Reversible[]): number {
  return allocations.reduce((sum, row) => sum + remainingAllocationCents(row), 0);
}
