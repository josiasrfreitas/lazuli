import type { Prisma } from "@lazuli/db";
import type { ReversePaymentInput } from "./payment-reversals.js";
import { readTerminationSnapshot } from "./termination-snapshot.js";
import { toDateOnlyString, type FinanceDatabase } from "./shared.js";

type Input = {
  database: FinanceDatabase;
  values: ReversePaymentInput;
  staffUserId: string;
  now: Date;
};

/** Holds the contracts, so that a termination in progress finishes before the money goes back. */
export async function lockReversedContracts({
  database,
  values,
}: Pick<Input, "database" | "values">): Promise<void> {
  const contracts = await database.contract.findMany({
    where: {
      orders: { some: { installments: { some: { allocations: { some: reversed(values) } } } } },
    },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  for (const { id } of contracts)
    await database.$queryRaw`SELECT id FROM "Contract" WHERE id = ${id}::uuid FOR UPDATE`;
}

/**
 * Money returned from an ended contract must not recreate its tuition as a debt. The exception is a
 * payment that never happened (a cancellation) of tuition already due when the student left: that
 * month is still owed.
 */
export async function releaseReversedTuition(input: Input): Promise<number> {
  const { database, values, staffUserId, now } = input;
  const installments = await database.installment.findMany({
    where: {
      waivedAt: null,
      deletedAt: null,
      allocations: { some: reversed(values) },
      order: {
        kind: "TUITION",
        cancelledAt: null,
        contract: { terminatedAt: { not: null }, deletedAt: null },
      },
    },
    select: {
      id: true,
      dueDate: true,
      order: {
        select: {
          contract: { select: { id: true, terminatedAt: true, terminationSnapshot: true } },
        },
      },
    },
  });
  const released = new Map<string, { snapshot: Prisma.JsonObject; ids: string[] }>();
  let count = 0;
  for (const { id, dueDate, order } of installments) {
    const { contract } = order;
    if (!contract?.terminatedAt) continue;
    const { effectiveDate, releasedAfterReversal } = readTerminationSnapshot({
      ...contract,
      terminatedAt: contract.terminatedAt,
    });
    if (values.kind === "CANCELLATION" && toDateOnlyString(dueDate) <= effectiveDate) continue;
    const entry = released.get(contract.id) ?? {
      snapshot: contract.terminationSnapshot as Prisma.JsonObject,
      ids: releasedAfterReversal,
    };
    count += 1;
    released.set(contract.id, { ...entry, ids: [...entry.ids, id] });
    await database.installment.update({
      where: { id },
      data: {
        waivedAt: now,
        waivedReason: "Pagamento devolvido depois do fim do contrato",
        updatedById: staffUserId,
      },
    });
  }
  for (const [id, { snapshot, ids }] of released)
    await database.contract.update({
      where: { id },
      data: { terminationSnapshot: { ...snapshot, releasedAfterReversal: ids } },
    });
  return count;
}

function reversed(values: ReversePaymentInput): Prisma.PaymentAllocationWhereInput {
  return { id: { in: values.allocations.map((row) => row.paymentAllocationId) } };
}
