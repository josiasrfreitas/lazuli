import type { Prisma } from "@lazuli/db";
import { withoutLeftovers } from "./canceled-leftovers.js";
import type { FinanceDatabase } from "./shared.js";

// Historical names must remain protected after the payer leaves the ledger.
export const agreementHistoryInstallment = {
  deletedAt: null,
  order: { deletedAt: null, cancelledAt: null },
} satisfies Prisma.InstallmentWhereInput;

export function activeAgreementInstallment(ids?: readonly string[]): Prisma.InstallmentWhereInput {
  const payer = { deletedAt: null, ...(ids && { id: { in: [...ids] } }) };
  return {
    ...agreementHistoryInstallment,
    order: {
      ...agreementHistoryInstallment.order,
      OR: [{ contract: { payer } }, { contractId: null, payer }],
    },
  };
}

// Batch only the extra fields for the authorized installment page.
export async function installmentDetails(
  database: FinanceDatabase,
  ids: string[],
): Promise<Map<string, { contractId: string | null; discountCents: number; negotiated: boolean }>> {
  const selected = { in: ids };
  const details = await database.installment.findMany({
    where: { id: selected },
    select: {
      id: true,
      order: { select: { contractId: true } },
      adjustments: {
        // Waived charges are no discount of the price; a collective reduction is told by `negotiated`.
        where: { deletedAt: null, type: "DISCOUNT", chargeOnly: false, renegotiationId: null },
        select: { amountCents: true, role: true, reason: true, paymentAllocationId: true },
      },
      allocations: {
        where: { deletedAt: null, paymentEntry: { deletedAt: null } },
        select: {
          id: true,
          amountCents: true,
          reversals: {
            where: { deletedAt: null, reversal: { deletedAt: null } },
            select: { amountCents: true, reversal: { select: { kind: true } } },
          },
        },
      },
    },
  });
  const active = { id: selected, ...activeAgreementInstallment() };
  const individual = await database.installmentAgreement.findMany({
    where: { deletedAt: null, installment: active },
    select: { installmentId: true },
  });
  const collective = await database.contractRenegotiation.findMany({
    where: { deletedAt: null, adjustments: { some: { deletedAt: null, installment: active } } },
    select: {
      adjustments: {
        where: { deletedAt: null, installment: active },
        select: { installmentId: true },
      },
    },
  });
  const negotiated = new Set(
    [...individual, ...collective.flatMap((item) => item.adjustments)].map(
      (item) => item.installmentId,
    ),
  );
  return new Map(
    details.map((item) => [
      item.id,
      {
        contractId: item.order.contractId,
        discountCents: withoutLeftovers(item.adjustments, item.allocations).reduce(
          (sum, change) => sum - change.amountCents,
          0,
        ),
        negotiated: negotiated.has(item.id),
      },
    ]),
  );
}
