import type { FinanceCancelMaterialOrderInput } from "@lazuli/validators";
import { badRequest, notFound } from "../../trpc/errors.js";
import { remainingAllocationCents } from "./payment-net.js";
import { lockInstallments } from "./payment-store.js";
import type { FinanceDatabase } from "./shared.js";

const PAID_MATERIAL_MESSAGE =
  "Este material já tem pagamento registrado. Cancele o recebimento antes de cancelar o material.";

type CancelledMaterial = { orderId: string; contractId: string | null; cancelledAt: Date };

/**
 * Cancels one contract material order without deleting rows. A paid material must have its
 * payments reversed first; ContractBook slots stay as they are. The order stores the command id,
 * so replaying the same command returns the original cancellation.
 */
export async function cancelMaterialOrder(input: {
  database: FinanceDatabase;
  staffUserId: string;
  values: FinanceCancelMaterialOrderInput;
  now: Date;
}): Promise<CancelledMaterial> {
  const { database, staffUserId, values, now } = input;
  await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${values.commandId}, 0))`;
  const found = await database.order.findUnique({
    where: { id: values.orderId },
    select: { contractId: true },
  });
  if (!found) throw notFound("Material não encontrado.");
  if (found.contractId) {
    await database.$queryRaw`SELECT id FROM "Contract" WHERE id = ${found.contractId}::uuid FOR UPDATE`;
  }
  await database.$queryRaw`SELECT id FROM "Order" WHERE id = ${values.orderId}::uuid FOR UPDATE`;
  const order = await database.order.findUnique({
    where: { id: values.orderId },
    select: {
      id: true,
      kind: true,
      contractId: true,
      deletedAt: true,
      cancelledAt: true,
      cancelledCommandId: true,
      installments: { where: { deletedAt: null }, select: { id: true } },
    },
  });
  if (!order || order.deletedAt || order.kind !== "MATERIAL") {
    throw notFound("Material não encontrado.");
  }
  if (order.cancelledAt) {
    if (order.cancelledCommandId === values.commandId) {
      return { orderId: order.id, contractId: order.contractId, cancelledAt: order.cancelledAt };
    }
    throw badRequest("Este material já foi cancelado.");
  }
  await assertNoActivePayment(database, {
    installmentIds: order.installments.map((row) => row.id),
    message: PAID_MATERIAL_MESSAGE,
  });
  await database.order.update({
    where: { id: order.id },
    data: {
      cancelledAt: now,
      cancelledReason: values.reason,
      cancelledCommandId: values.commandId,
      updatedById: staffUserId,
    },
  });
  return { orderId: order.id, contractId: order.contractId, cancelledAt: now };
}

/** Locks the installments and refuses while any receipt on them has not been reversed. */
export async function assertNoActivePayment(
  database: FinanceDatabase,
  { installmentIds, message }: { installmentIds: string[]; message: string },
): Promise<void> {
  await lockInstallments(database, installmentIds);
  const allocations = await database.paymentAllocation.findMany({
    where: {
      installmentId: { in: installmentIds },
      deletedAt: null,
      paymentEntry: { deletedAt: null },
    },
    select: {
      amountCents: true,
      reversals: {
        where: { deletedAt: null, reversal: { deletedAt: null } },
        select: { amountCents: true },
      },
    },
  });
  if (allocations.some((allocation) => remainingAllocationCents(allocation) > 0)) {
    throw badRequest(message);
  }
}
