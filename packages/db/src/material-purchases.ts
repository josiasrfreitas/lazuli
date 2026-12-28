import type { Prisma } from "./generated/prisma/client.js";
import { materialSalePaid } from "@lazuli/domain";
import type { TransactionClient } from "./client.js";

export function studentMaterialSaleWhere(studentIds: string[]): Prisma.MaterialOrderWhereInput {
  return {
    order: {
      deletedAt: null,
      cancelledAt: null,
      OR: [
        { contract: { studentId: { in: studentIds }, deletedAt: null } },
        {
          contractId: null,
          beneficiaries: { some: { studentId: { in: studentIds }, deletedAt: null } },
        },
      ],
    },
  };
}

/** Who a sale belongs to: its contract, or the order itself when it was sold without one. */
export const materialSalePartiesSelect = {
  payerId: true,
  contract: { select: { studentId: true, payerId: true } },
  beneficiaries: { where: { deletedAt: null }, select: { studentId: true } },
} satisfies Prisma.OrderSelect;

export function materialSaleParties(
  order: Prisma.OrderGetPayload<{ select: typeof materialSalePartiesSelect }>,
): { studentId: string | null; payerId: string | null } {
  return {
    studentId: order.contract?.studentId ?? order.beneficiaries[0]?.studentId ?? null,
    payerId: order.contract?.payerId ?? order.payerId,
  };
}

/** Older orders stored a single book directly on the sale; newer orders have item lines. */
export function purchasedBooks<Book>(items: Book[], legacyBook: Book): Book[] {
  return items.length > 0 ? items : [legacyBook];
}

export type MaterialCoverage = {
  /** Stages whose book was paid, even partly, or has nothing left to collect. */
  paid: Set<string>;
  /** Stages with an active sale still waiting for its first payment. */
  awaitingPayment: Set<string>;
};

const coverageInstallments = {
  where: { deletedAt: null },
  select: {
    amountCents: true,
    waivedAt: true,
    allocations: {
      where: { deletedAt: null, paymentEntry: { deletedAt: null } },
      select: {
        amountCents: true,
        reversals: {
          where: { deletedAt: null, reversal: { deletedAt: null } },
          select: { amountCents: true },
        },
      },
    },
  },
} as const;

/**
 * Splits each student's book sales into paid and awaiting payment. A receivable only plans the
 * payment: academic coverage reads `paid`, while sales read both sets so a book is never sold twice.
 */
export async function readMaterialCoverage(
  database: Pick<TransactionClient, "materialOrder">,
  studentIds: string[],
): Promise<Map<string, MaterialCoverage>> {
  const sales = await database.materialOrder.findMany({
    where: studentMaterialSaleWhere(studentIds),
    select: {
      stageId: true,
      items: { select: { stageId: true } },
      order: {
        select: {
          ...materialSalePartiesSelect,
          installments: coverageInstallments,
        },
      },
    },
  });
  const byStudent = new Map<string, MaterialCoverage>();
  for (const sale of sales) {
    const { studentId: id } = materialSaleParties(sale.order);
    if (!id) continue;
    const coverage = byStudent.get(id) ?? { paid: new Set(), awaitingPayment: new Set() };
    const paid = materialSalePaid(
      sale.order.installments.map((line) => ({
        amountCents: line.amountCents,
        waived: line.waivedAt !== null,
        netPaidCents: line.allocations.reduce(
          (sum, allocation) =>
            sum +
            allocation.amountCents -
            allocation.reversals.reduce((total, reversal) => total + reversal.amountCents, 0),
          0,
        ),
      })),
    );
    for (const book of purchasedBooks(sale.items, { stageId: sale.stageId }))
      (paid ? coverage.paid : coverage.awaitingPayment).add(book.stageId);
    byStudent.set(id, coverage);
  }
  for (const coverage of byStudent.values())
    for (const stageId of coverage.paid) coverage.awaitingPayment.delete(stageId);
  return byStudent;
}

/** Stages whose book counts as acquired for academic coverage: paid, never merely receivable. */
export async function readAcquiredStages(
  database: Pick<TransactionClient, "materialOrder">,
  studentIds: string[],
): Promise<Map<string, Set<string>>> {
  const coverage = await readMaterialCoverage(database, studentIds);
  return new Map([...coverage].map(([id, sets]) => [id, sets.paid]));
}

/** Stages already sold, paid or not, so no flow offers the same book again. */
export function soldStages(coverage: MaterialCoverage | undefined): Set<string> {
  return new Set([...(coverage?.paid ?? []), ...(coverage?.awaitingPayment ?? [])]);
}
