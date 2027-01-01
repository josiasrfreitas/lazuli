import type { FinanceInstallmentRow } from "@lazuli/validators";
import { remainingAllocationCents } from "./payment-net.js";
import type { FinanceDatabase } from "./shared.js";

export type InstallmentReceipt = Required<
  Pick<FinanceInstallmentRow, "paymentMethodNames" | "hasProof">
>;

/** How each installment was paid and whether a proof is attached; reversed receipts do not count. */
export async function readInstallmentReceipts(
  database: FinanceDatabase,
  installmentIds: string[],
): Promise<Map<string, InstallmentReceipt>> {
  if (installmentIds.length === 0) return new Map();
  const allocations = await database.paymentAllocation.findMany({
    where: {
      installmentId: { in: installmentIds },
      deletedAt: null,
      paymentEntry: { is: { deletedAt: null } },
    },
    select: {
      installmentId: true,
      paymentEntry: {
        select: {
          paymentMethod: { select: { name: true } },
          proofs: { where: { deletedAt: null }, select: { id: true }, take: 1 },
        },
      },
      amountCents: true,
      reversals: {
        where: { deletedAt: null, reversal: { deletedAt: null } },
        select: { amountCents: true },
      },
    },
  });
  const receipts = new Map<string, { names: Set<string>; hasProof: boolean }>();
  for (const allocation of allocations) {
    if (remainingAllocationCents(allocation) <= 0) continue;
    const { installmentId, paymentEntry } = allocation;
    const receipt = receipts.get(installmentId) ?? { names: new Set(), hasProof: false };
    receipt.names.add(paymentEntry.paymentMethod.name);
    receipt.hasProof ||= paymentEntry.proofs.length > 0;
    receipts.set(installmentId, receipt);
  }
  return new Map(
    [...receipts].map(([installmentId, { names, hasProof }]) => [
      installmentId,
      {
        paymentMethodNames: [...names].toSorted((left, right) =>
          left.localeCompare(right, "pt-BR"),
        ),
        hasProof,
      },
    ]),
  );
}
