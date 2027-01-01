import type { Prisma } from "@lazuli/db";
import { remainingAllocationCents } from "./payment-net.js";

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
  const available = remainingAllocationCents(row);
  return { reversed: row.amountCents - available, available };
}
export const receiptFields = {
  id: true,
  date: true,
  payerId: true,
  method: true,
  _count: { select: { proofs: { where: { deletedAt: null } } } },
} satisfies Prisma.PaymentEntrySelect;
