import type { FinanceInstallmentRow } from "@lazuli/validators";

import type { StudentContract } from "./student-contracts-model";

/** Where a change to a charge goes: each kind has its own command on the server. */
export type ChargeEdit = { kind: "fee"; contractId: string } | { kind: "order" };

/** The contract behind each order; a charge posted on its own has none. */
export function contractsByOrder(
  contracts: readonly StudentContract[],
): ReadonlyMap<string, string> {
  return new Map(
    contracts.flatMap((contract) => contract.orderIds.map((id) => [id, contract.id] as const)),
  );
}

function open(row: FinanceInstallmentRow): boolean {
  return row.collectibleBalanceCents > 0 && row.terminationRole === undefined;
}

/** Null for what this screen cannot change: paid, waived, settlements and contract books. */
export function chargeEdit(
  row: FinanceInstallmentRow,
  contractId: string | undefined,
): ChargeEdit | null {
  if (!open(row) || !row.chargeSource) return null;
  // A book sale also has its own price and scholarship: it is cancelled and sold again.
  if (row.chargeSource !== "CONTRACT")
    return row.paidAmountCents > 0 || row.material ? null : { kind: "order" };
  if (!contractId) return null;
  return row.origin === "ENROLLMENT_FEE" ? { kind: "fee", contractId } : null;
}
