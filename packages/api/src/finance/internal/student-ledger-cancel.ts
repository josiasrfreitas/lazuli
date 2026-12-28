import { randomUUID } from "node:crypto";
import type { Prisma } from "@lazuli/db";
import { badRequest, conflict } from "../../trpc/errors.js";
import { dropEmptyHoldings } from "./payment-cancellation.js";
import { remainingAllocationCents } from "./payment-net.js";
import type { LedgerContext } from "./student-ledger-context.js";
import { NO_METHOD } from "./student-ledger-query.js";
import { sortStrings, toDateOnly, type FinanceDatabase } from "./shared.js";

const allocationSelect = {
  id: true,
  receiptId: true,
  amountCents: true,
  installmentId: true,
  creditFromId: true,
  paymentEntryId: true,
  paymentEntry: {
    include: { allocations: { select: { amountCents: true, installmentId: true } } },
  },
  reversals: {
    where: { deletedAt: null, reversal: { deletedAt: null } },
    select: { amountCents: true },
  },
} as const;
type Found = Prisma.PaymentAllocationGetPayload<{ select: typeof allocationSelect }>;
/** What a corrected receipt keeps from the one it replaces. */
export type ReceiptOrigin = Found["paymentEntry"];

/** A receipt of one charge: its identity alone never says whose money it is. */
export type ChargeReceipt = { chargeId: string; receiptId: string };

/** The parts of the receipts: what stayed on their own charge and what it sent somewhere else. */
export const ofReceipts = (receipts: ChargeReceipt[]): Prisma.PaymentAllocationWhereInput => ({
  OR: receipts.map(({ chargeId, receiptId }) => ({
    AND: [
      { OR: [{ receiptId }, { id: receiptId, receiptId: null }] },
      { OR: [{ installmentId: chargeId, creditFromId: null }, { creditFromId: chargeId }] },
    ],
  })),
});

async function findAllocations(
  database: FinanceDatabase,
  receipts: ChargeReceipt[],
): Promise<Found[]> {
  return database.paymentAllocation.findMany({
    where: ofReceipts(receipts),
    orderBy: { createdAt: "asc" },
    select: allocationSelect,
  });
}
type Owned = Pick<Found, "id" | "receiptId" | "installmentId" | "creditFromId">;
/** The charge a part of a receipt belongs to, wherever its money went. */
const ownerOf = (row: Owned): ChargeReceipt => ({
  chargeId: row.creditFromId ?? row.installmentId,
  receiptId: row.receiptId ?? row.id,
});
export const receiptKey = ({ chargeId, receiptId }: ChargeReceipt): string =>
  `${chargeId}:${receiptId}`;

/** One request at a time enters a receipt, so that nobody checks an identity about to be used. */
async function lockReceipts(database: FinanceDatabase, receiptIds: string[]): Promise<void> {
  for (const id of sortStrings([...new Set(receiptIds)]))
    await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`receipt:${id}`}, 0))`;
}

/**
 * Refuses to enter a receipt with the identity of money that is on another charge. One that was
 * already on this charge may always come back, even when old records repeat its identity.
 */
export async function assertNewReceipts(
  database: FinanceDatabase,
  receipts: ChargeReceipt[],
): Promise<void> {
  const ids = receipts.map(({ receiptId }) => receiptId);
  await lockReceipts(database, ids);
  const rows = await database.paymentAllocation.findMany({
    where: { OR: [{ receiptId: { in: ids } }, { id: { in: ids }, receiptId: null }] },
    select: { id: true, receiptId: true, installmentId: true, creditFromId: true },
  });
  const known = new Set(rows.map((row) => receiptKey(ownerOf(row))));
  const used = [...rows.map((row) => ownerOf(row).receiptId), ...ids];
  const isTaken = (receipt: ChargeReceipt): boolean =>
    !known.has(receiptKey(receipt)) && used.filter((id) => id === receipt.receiptId).length > 1;
  if (receipts.some((receipt) => isTaken(receipt)))
    throw conflict(
      "Este recebimento já foi usado em outra cobrança. Nada foi salvo; atualize a página e receba de novo.",
    );
}

/** The payment each receipt was last part of, standing or not, by its key. */
export async function receiptOrigins(
  database: FinanceDatabase,
  receipts: ChargeReceipt[],
): Promise<Map<string, ReceiptOrigin>> {
  const rows = await findAllocations(database, receipts);
  return new Map(rows.map((row) => [receiptKey(ownerOf(row)), row.paymentEntry]));
}

type Line = { allocation: Found; cents: number };

async function reverse(
  { database, actor, text, today }: LedgerContext,
  input: {
    lines: Line[];
    refund: LedgerContext["refunds"][number] | null;
    id?: string | undefined;
  },
): Promise<void> {
  const { lines, refund } = input;
  const [first] = lines;
  if (!first) return;
  const method = refund ? refund.method : null;
  const data: Pick<
    Prisma.PaymentReversalUncheckedCreateInput,
    "kind" | "occurredOn" | "refundMethod" | "refundReference"
  > = {
    kind: refund ? "REFUND" : "CANCELLATION",
    occurredOn: toDateOnly(refund ? refund.on : today),
    refundMethod: method,
    refundReference: refund?.reference || null,
  };
  const commandId = randomUUID();
  await database.paymentReversal.create({
    data: {
      ...data,
      ...(input.id && { id: input.id }),
      commandId,
      commandFingerprint: commandId,
      paymentEntryId: first.allocation.paymentEntryId,
      amountCents: lines.reduce((sum, { cents }) => sum + cents, 0),
      reason: refund?.reason ?? text,
      createdById: actor.id,
      allocations: {
        create: lines.map(({ allocation, cents }) => ({
          paymentAllocationId: allocation.id,
          amountCents: cents,
        })),
      },
    },
  });
}

/** The part of what stands of a receipt that goes back. */
function givenBack(lines: Line[], cents: number): Line[] {
  let left = cents;
  const given: Line[] = [];
  // What was above the charge is the first to go back.
  const order = lines.toSorted(
    (left, right) =>
      Number(right.allocation.creditFromId !== null) -
      Number(left.allocation.creditFromId !== null),
  );
  for (const { allocation, cents: standing } of order) {
    const back = Math.min(left, standing);
    left -= back;
    if (back > 0) given.push({ allocation, cents: back });
  }
  if (left > 0) throw badRequest("A devolução é maior que o valor recebido.");
  return given;
}

async function assertRefund(
  { database, today }: LedgerContext,
  { refund, paidOn }: { refund: LedgerContext["refunds"][number]; paidOn: string },
): Promise<void> {
  if (refund.on > today) throw badRequest("A data da devolução não pode estar no futuro.");
  if (refund.on < paidOn) throw badRequest("A devolução não pode anteceder o recebimento.");
  const method = await database.paymentMethod.findFirst({
    where: { code: refund.method, active: true },
    select: { id: true },
  });
  if (!method && refund.method !== NO_METHOD)
    throw badRequest("Selecione uma forma de devolução disponível.");
}

const standingOf = (found: Found[]): Line[] =>
  found
    .map((allocation) => ({ allocation, cents: remainingAllocationCents(allocation) }))
    .filter(({ cents }) => cents > 0);

type RefundLine = { id: string; paymentReversalId: string; amountCents: number };
/**
 * A receipt entered again since the money went back is on another payment, and that is the one a
 * refund being redone comes out of. One that still stands where it was stays there.
 */
export async function followReceipt(
  { database }: LedgerContext,
  { receipt, lines }: { receipt: ChargeReceipt; lines: (RefundLine & { allocationId: string })[] },
): Promise<void> {
  const found = await findAllocations(database, [receipt]);
  const room = new Map(standingOf(found).map((row) => [row.allocation.id, row]));
  for (const { id, paymentReversalId, amountCents, allocationId } of lines) {
    const before = found.find((row) => row.id === allocationId);
    if (!before) continue;
    const fitting = [...room.values()].filter(({ cents }) => cents >= amountCents);
    const place =
      fitting.find(({ allocation }) => allocation.id === allocationId) ??
      fitting.find(
        ({ allocation }) => (allocation.creditFromId === null) === (before.creditFromId === null),
      );
    if (!place) continue;
    place.cents -= amountCents;
    const { allocation } = place;
    if (allocation.id === allocationId) continue;
    await database.paymentReversalAllocation.update({
      where: { id },
      data: { paymentAllocationId: allocation.id },
    });
    await database.paymentReversal.update({
      where: { id: paymentReversalId, deletedAt: {} },
      data: { paymentEntryId: allocation.paymentEntryId },
    });
  }
}

/** Records the money given back and says which charges it came from. */
export async function refundReceipt(
  context: LedgerContext,
  input: { refund: LedgerContext["refunds"][number]; paidOn: string; chargeId: string },
): Promise<string[]> {
  const { refund, chargeId } = input;
  await assertRefund(context, input);
  const lines = standingOf(
    await findAllocations(context.database, [{ chargeId, receiptId: refund.receiptId }]),
  );
  const total = lines.reduce((sum, { cents }) => sum + cents, 0);
  const given = givenBack(lines, refund.cents ?? total);
  // A receipt may stand on more than one payment after a correction, and a refund is of one.
  const entryIds = new Set(given.map(({ allocation }) => allocation.paymentEntryId));
  for (const [index, entryId] of [...entryIds].entries())
    await reverse(context, {
      lines: given.filter(({ allocation }) => allocation.paymentEntryId === entryId),
      refund,
      id: index === 0 ? refund.id : undefined,
    });
  return given.map(({ allocation }) => allocation.installmentId);
}

/**
 * Takes receipts off their charges, with what was written because of them. A correction leaves a
 * reversal and a new receipt with the same identity, so nothing that was recorded is erased.
 * Answers with the allocations that left, for what came after them to be worked out again.
 */
export async function takeBackReceipts(
  context: LedgerContext,
  receipts: ChargeReceipt[],
): Promise<string[]> {
  const { database, actor, now } = context;
  if (receipts.length === 0) return [];
  const found = await findAllocations(database, receipts);
  const standing = standingOf(found);
  for (const entryId of new Set(standing.map(({ allocation }) => allocation.paymentEntryId)))
    await reverse(context, {
      lines: standing.filter(({ allocation }) => allocation.paymentEntryId === entryId),
      refund: null,
    });
  await database.installmentAdjustment.updateMany({
    where: { paymentAllocationId: { in: found.map(({ id }) => id) } },
    data: { deletedAt: now, updatedById: actor.id },
  });
  await dropEmptyHoldings(database, {
    installmentIds: found.map(({ installmentId }) => installmentId),
    staffUserId: actor.id,
  });
  return standing.map(({ allocation }) => allocation.id);
}
