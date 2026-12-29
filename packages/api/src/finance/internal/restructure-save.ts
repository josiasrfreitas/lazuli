import { randomUUID } from "node:crypto";
import { lockRegistrations } from "@lazuli/db/registrations";
import { Prisma } from "@lazuli/db/prisma";
import { fixedDiscountRow } from "./restructure-discount.js";
import type { InstallmentTerms } from "./installment-terms.js";
import { lockInstallments } from "./payment-store.js";
import { saveMove, type SaveContext } from "./restructure-move.js";
import { saveSaleTotals } from "./restructure-sale.js";
import type { TuitionChange } from "./restructure-schedule.js";
import { toDateOnly, type FinanceDatabase } from "./shared.js";

export async function lockSchedule(database: FinanceDatabase, contractId: string): Promise<void> {
  const owner = await database.contract.findUnique({
    where: { id: contractId },
    select: { studentId: true },
  });
  // Before the contract, in the order of students/lock.ts, since its term moves the registration.
  if (owner) await lockRegistrations(database, [owner.studentId]);
  await database.$queryRaw`SELECT id FROM "Contract" WHERE id = ${contractId}::uuid FOR UPDATE`;
  await database.$queryRaw`SELECT id FROM "Order" WHERE contract_id = ${contractId}::uuid ORDER BY id FOR UPDATE`;
  const rows = await database.installment.findMany({
    where: { order: { contractId, deletedAt: null, cancelledAt: null }, deletedAt: null },
    select: { id: true },
  });
  await lockInstallments(database, rows.map((row) => row.id).toSorted());
}

type SaveInput = {
  change: TuitionChange;
  context: SaveContext;
  /** A shift keeps the agreed day, or sets it, whatever the short months did to the dates. */
  keepsDueDay: { dueDay: number | null } | null;
  /** The terms a new installment of this amount keeps; null follows the contract. */
  termsFor: (amountCents: number) => InstallmentTerms | null;
};

export async function saveTuition(database: FinanceDatabase, input: SaveInput): Promise<void> {
  const {
    change: { orderId, removed, moved },
    context,
  } = input;
  const { staffUserId, now } = context;
  if (removed.length > 0)
    await database.installment.updateMany({
      where: { orderId, id: { in: removed.map((row) => row.installmentId) } },
      data: { deletedAt: now, updatedById: staffUserId },
    });
  for (const move of moved) await saveMove(database, { move, context });
  await saveNumbers(database, { orderId, staffUserId, renumbered: input.change.renumbered });
  await saveAdded(database, input);
  const agreed = input.keepsDueDay && (await agreedDueDay(database, orderId));
  await saveOrder(database, {
    orderId,
    staffUserId,
    ...(agreed && { dueDay: input.keepsDueDay?.dueDay ?? agreed }),
  });
  if (input.change.kind === "MATERIAL" && moved.some((row) => row.nominalChangeCents !== 0))
    await saveSaleTotals(database, orderId);
}

async function saveAdded(
  database: FinanceDatabase,
  { change: { orderId, added }, context: { staffUserId }, termsFor }: SaveInput,
): Promise<void> {
  if (added.length === 0) return;
  const rows = added.map(({ fixedDiscountCents = 0, amountCents, dueDate, sequenceNumber }) => ({
    id: randomUUID(),
    sequenceNumber,
    amountCents: amountCents + fixedDiscountCents,
    fixedDiscountCents,
    agreedTerms: termsFor(amountCents) ?? Prisma.DbNull,
    orderId,
    dueDate: toDateOnly(dueDate),
    createdById: staffUserId,
    updatedById: staffUserId,
  }));
  await database.installment.createMany({
    data: rows.map(({ fixedDiscountCents: _apart, ...row }) => row),
  });
  const discounted = rows.filter(({ fixedDiscountCents }) => fixedDiscountCents > 0);
  if (discounted.length > 0)
    await database.installmentAdjustment.createMany({
      data: discounted.map((row) => ({
        ...fixedDiscountRow(row.fixedDiscountCents, staffUserId),
        installmentId: row.id,
      })),
    });
}

async function agreedDueDay(database: FinanceDatabase, orderId: string): Promise<number> {
  const { dueDay } = await database.order.findUniqueOrThrow({
    where: { id: orderId },
    select: { dueDay: true },
  });
  return dueDay;
}

/**
 * An active order never repeats a number, not even between two statements. The rows that change
 * first leave the range in use, then each takes its final number.
 */
async function saveNumbers(
  database: FinanceDatabase,
  input: { orderId: string; staffUserId: string; renumbered: TuitionChange["renumbered"] },
): Promise<void> {
  const { orderId, staffUserId, renumbered } = input;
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

/**
 * The date that says the number of an installment: more time given to it is no other place in the
 * schedule, so the date from before the agreements counts.
 */
export const agreedDueDate = (row: {
  dueDate: Date;
  agreements: readonly { previousDueDate: Date }[];
}): Date => row.agreements[0]?.previousDueDate ?? row.dueDate;

/** Numbers the active rows 1..n by due date; `previous` numbers settle rows due the same day. */
export async function numberByDueDate(
  database: FinanceDatabase,
  input: { orderId: string; staffUserId: string; previous: ReadonlyMap<string, number> },
): Promise<void> {
  const { orderId, staffUserId, previous } = input;
  const rows = await database.installment.findMany({
    where: { orderId },
    select: {
      id: true,
      sequenceNumber: true,
      dueDate: true,
      agreements: {
        where: { deletedAt: null },
        orderBy: [{ effectiveDate: "asc" }, { createdAt: "asc" }],
        select: { previousDueDate: true },
      },
    },
  });
  const order = (row: { id: string; sequenceNumber: number }): number =>
    previous.get(row.id) ?? row.sequenceNumber;
  const renumbered = rows
    .toSorted(
      (left, right) =>
        agreedDueDate(left).getTime() - agreedDueDate(right).getTime() ||
        order(left) - order(right),
    )
    .map((row, index) => ({ installmentId: row.id, from: row.sequenceNumber, to: index + 1 }))
    .filter((row) => row.from !== row.to);
  await saveNumbers(database, { orderId, staffUserId, renumbered });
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

/** Refreshes the order from its rows; an undo passes the due day it had before. */
export async function saveOrder(
  database: FinanceDatabase,
  input: { orderId: string; staffUserId: string; dueDay?: number },
): Promise<void> {
  const { orderId, staffUserId } = input;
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
      dueDay: input.dueDay ?? usualDueDay(dates, dueDay),
      // Contract detail and material purchases still need an anchor for an empty schedule.
      ...(dates[0] && { firstDueDate: dates[0] }),
      updatedById: staffUserId,
    },
  });
}
