import type { Prisma } from "@lazuli/db";

export function studentPaymentWhere(studentId?: string): Prisma.PaymentEntryWhereInput {
  return {
    deletedAt: null,
    allocations: { some: studentPaymentAllocationWhere(studentId) },
  };
}

export function studentPaymentAllocationWhere(
  studentId?: string,
): Prisma.PaymentAllocationWhereInput {
  return {
    deletedAt: null,
    installment: {
      order: {
        OR: [
          studentId ? { contract: { studentId } } : { contractId: { not: null } },
          { beneficiaries: { some: { ...(studentId && { studentId }), deletedAt: null } } },
        ],
      },
    },
  };
}

export const activeAllocation = {
  deletedAt: null,
  paymentEntry: { deletedAt: null },
} satisfies Prisma.PaymentAllocationWhereInput;

export const allocationAmounts = {
  amountCents: true,
  reversals: {
    where: { deletedAt: null, reversal: { deletedAt: null } },
    select: { amountCents: true },
  },
} satisfies Prisma.PaymentAllocationSelect;

export function paymentAmounts(row: {
  amountCents: number;
  reversals: { amountCents: number }[];
}): { reversed: number; available: number } {
  const reversed = row.reversals.reduce((sum, item) => sum + item.amountCents, 0);
  return { reversed, available: row.amountCents - reversed };
}
export const receiptFields = {
  id: true,
  date: true,
  payerId: true,
  method: true,
  _count: { select: { proofs: { where: { deletedAt: null } } } },
} satisfies Prisma.PaymentEntrySelect;
