import type { TransactionClient } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";
import { sql } from "kysely";
import { ledgerQuery } from "./installments-query.js";
import { remainingAllocationCents } from "./payment-net.js";
import { lockInstallments } from "./payment-store.js";

export type StudentRemovalFinance = {
  contracts: number;
  openCharges: { count: number; cents: number };
  /** Receipts not fully reversed. While there is any, the student cannot be deleted. */
  payments: { count: number; cents: number };
  /** Kept as they are, with every other student they pay for. */
  payers: string[];
};

/**
 * Holds these orders so that no payment lands on them meanwhile. The orders come first, as in the
 * commands that correct or remove a charge; the opposite order would let the two deadlock.
 */
export async function lockOrderInstallments(
  database: TransactionClient,
  orderIds: string[],
): Promise<void> {
  await database.$queryRaw`
    SELECT id FROM "Order" WHERE id = ANY(${orderIds}::uuid[]) ORDER BY id FOR UPDATE
  `;
  const installments = await database.installment.findMany({
    where: { orderId: { in: orderIds } },
    select: { id: true },
  });
  await lockInstallments(database, installments.map(({ id }) => id).toSorted());
}

/** What the finance side of a student holds, for the review that precedes deleting the record. */
export async function readStudentRemovalFinance(
  database: TransactionClient,
  { studentId, orderIds, now }: { studentId: string; orderIds: string[]; now: Date },
): Promise<StudentRemovalFinance> {
  const contracts = await database.contract.findMany({
    where: { studentId, deletedAt: null },
    select: { payer: { select: { name: true } } },
  });
  const orders = await database.order.findMany({
    where: { id: { in: orderIds }, payerId: { not: null } },
    select: { payer: { select: { name: true } } },
  });
  const openCharges = await ledgerQuery({
    kysely: database.$kysely,
    businessDate: saoPauloDateOnly(now),
    search: undefined,
    studentId,
  })
    .selectFrom("ledger")
    .select([
      sql<number>`count(*)::int`.as("count"),
      sql<number>`coalesce(sum("collectibleBalanceCents"), 0)::float8`.as("cents"),
    ])
    .where("collectibleBalanceCents", ">", 0)
    .executeTakeFirstOrThrow();
  const names = [...contracts, ...orders].flatMap(({ payer }) => (payer ? [payer.name] : []));
  return {
    contracts: contracts.length,
    openCharges,
    payments: await activePayments(database, orderIds),
    payers: [...new Set(names)].toSorted((left, right) => left.localeCompare(right, "pt-BR")),
  };
}

async function activePayments(
  database: TransactionClient,
  orderIds: string[],
): Promise<{ count: number; cents: number }> {
  const allocations = await database.paymentAllocation.findMany({
    where: {
      deletedAt: null,
      paymentEntry: { deletedAt: null },
      installment: { orderId: { in: orderIds } },
    },
    select: {
      paymentEntryId: true,
      amountCents: true,
      reversals: {
        where: { deletedAt: null, reversal: { deletedAt: null } },
        select: { amountCents: true },
      },
    },
  });
  const active = allocations.filter((row) => remainingAllocationCents(row) > 0);
  return {
    count: new Set(active.map((row) => row.paymentEntryId)).size,
    cents: active.reduce((sum, row) => sum + remainingAllocationCents(row), 0),
  };
}
