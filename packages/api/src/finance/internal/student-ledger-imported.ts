import { IMPORT_MATCHES } from "./canceled-leftovers.js";
import { refreshOrders } from "./student-ledger-charges.js";
import type { LedgerContext } from "./student-ledger-context.js";

/** The imported receipt came before any other: only with it does its entry come back. */
async function withFirstReceipt(
  database: LedgerContext["database"],
  charges: { id: string; receipts: { id: string }[] }[],
): Promise<string[]> {
  const first = await database.paymentAllocation.findMany({
    where: { installmentId: { in: charges.map(({ id }) => id) }, creditFromId: null },
    orderBy: [{ installmentId: "asc" }, { createdAt: "asc" }],
    distinct: ["installmentId"],
    select: { id: true, receiptId: true, installmentId: true },
  });
  const known = new Map(first.map((row) => [row.installmentId, row.receiptId ?? row.id]));
  return charges
    .filter(({ id, receipts }) => receipts.some((receipt) => receipt.id === known.get(id)))
    .map(({ id }) => id);
}

/**
 * What the import wrote to match a receipt left with it. When undoing brings that receipt back at
 * the same price, the entry comes back too instead of an agreement that nobody made, so that taking
 * the receipt out again still takes it. Run after the receipts are in.
 */
export async function returnImported(
  context: LedgerContext,
  charges: { id: string; receipts: { id: string }[] }[],
): Promise<void> {
  if (!context.reverting || charges.length === 0) return;
  const { database, actor } = context;
  const installmentIds = await withFirstReceipt(database, charges);
  const rows = await database.installmentAdjustment.findMany({
    where: {
      installmentId: { in: installmentIds },
      deletedAt: { not: null },
      role: null,
      paymentAllocationId: null,
      OR: IMPORT_MATCHES.map((start) => ({ reason: { startsWith: start } })),
    },
    select: {
      id: true,
      amountCents: true,
      installmentId: true,
      installment: { select: { orderId: true, amountCents: true } },
    },
  });
  const orderIds = new Set<string>();
  for (const { id, amountCents, installmentId, installment } of rows) {
    const written = { deletedAt: context.now, updatedById: actor.id };
    if (amountCents > 0) {
      const { count } = await database.installment.updateMany({
        where: { id: installmentId, amountCents: { gt: amountCents } },
        data: { amountCents: installment.amountCents - amountCents, updatedById: actor.id },
      });
      if (count === 0) continue;
      orderIds.add(installment.orderId);
    } else {
      const { count } = await database.installmentAdjustment.updateMany({
        where: { installmentId, role: "FIXED_DISCOUNT", amountCents },
        data: written,
      });
      if (count === 0) continue;
    }
    await database.installmentAdjustment.update({
      where: { id, deletedAt: { not: null } },
      data: { deletedAt: null, updatedById: actor.id },
    });
  }
  await refreshOrders(context, orderIds);
}
