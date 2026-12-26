import { saveMove, type SaveContext } from "./restructure-move.js";
import type { TuitionChange } from "./restructure-schedule.js";
import { toDateOnly, type FinanceDatabase } from "./shared.js";

type SaveInput = {
  change: TuitionChange;
  context: SaveContext;
  now: Date;
};

export async function saveTuition(database: FinanceDatabase, input: SaveInput): Promise<void> {
  const {
    change: { orderId, removed, added, moved },
    context,
    now,
  } = input;
  const { staffUserId } = context;
  if (removed.length > 0)
    await database.installment.updateMany({
      where: { orderId, id: { in: removed.map((row) => row.installmentId) } },
      data: { deletedAt: now, updatedById: staffUserId },
    });
  for (const move of moved) await saveMove(database, { move, context });
  await saveNumbers(database, input);
  if (added.length > 0)
    await database.installment.createMany({
      data: added.map((line) => ({
        ...line,
        orderId,
        dueDate: toDateOnly(line.dueDate),
        createdById: staffUserId,
        updatedById: staffUserId,
      })),
    });
  await saveOrder(database, { orderId, staffUserId });
}

/**
 * An active order never repeats a number, not even between two statements. The rows that change
 * first leave the range in use, then each takes its final number.
 */
async function saveNumbers(database: FinanceDatabase, input: SaveInput): Promise<void> {
  const {
    change: { orderId, renumbered },
    context: { staffUserId },
  } = input;
  if (renumbered.length === 0) return;
  const { _max } = await database.installment.aggregate({
    where: { orderId },
    _max: { sequenceNumber: true },
  });
  const highest = Math.max(_max.sequenceNumber ?? 0, ...renumbered.map((row) => row.to));
  await database.installment.updateMany({
    where: { orderId, id: { in: renumbered.map((row) => row.installmentId) } },
    data: { sequenceNumber: { increment: highest } },
  });
  for (const row of renumbered)
    await database.installment.update({
      where: { id: row.installmentId },
      data: { sequenceNumber: row.to, updatedById: staffUserId },
    });
}

/** The day most installments fall due; a tie keeps the agreed day, or else the latest one. */
function usualDueDay(dates: Date[], agreed: number): number {
  const counts = new Map<number, number>();
  for (const date of dates) {
    const day = date.getUTCDate();
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  const most = Math.max(0, ...counts.values());
  if (most === 0 || counts.get(agreed) === most) return agreed;
  const latest = dates.findLast((date) => counts.get(date.getUTCDate()) === most);
  return latest?.getUTCDate() ?? agreed;
}

async function saveOrder(
  database: FinanceDatabase,
  { orderId, staffUserId }: { orderId: string; staffUserId: string },
): Promise<void> {
  const { dueDay, installments } = await database.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      dueDay: true,
      installments: {
        where: { deletedAt: null },
        orderBy: { sequenceNumber: "asc" },
        select: { amountCents: true, dueDate: true },
      },
    },
  });
  const dates = installments.map((row) => row.dueDate);
  await database.order.update({
    where: { id: orderId },
    data: {
      // Order stores nominal principal. Existing adjustments are still applied by the ledger.
      principalAmountCents: installments.reduce((sum, row) => sum + row.amountCents, 0),
      installmentCount: installments.length,
      dueDay: usualDueDay(dates, dueDay),
      // Contract detail and material purchases still need an anchor for an empty schedule.
      ...(dates[0] && { firstDueDate: dates[0] }),
      updatedById: staffUserId,
    },
  });
}
