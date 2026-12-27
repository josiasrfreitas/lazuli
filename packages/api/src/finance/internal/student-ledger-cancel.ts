import { randomUUID } from "node:crypto";
import type { Prisma } from "@lazuli/db";
import { badRequest, conflict } from "../../trpc/errors.js";
import { dropEmptyHoldings } from "./payment-cancellation.js";
import { remainingAllocationCents } from "./payment-net.js";
import type { LedgerContext } from "./student-ledger-context.js";
import { NO_METHOD } from "./student-ledger-query.js";
import { toDateOnly, type FinanceDatabase } from "./shared.js";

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
const receiptOf = ({ id, receiptId }: Found): string => receiptId ?? id;

/** Refuses to enter a receipt with the identity of money that is on another charge. */
export async function assertNewReceipts(
  database: FinanceDatabase,
  receipts: ChargeReceipt[],
): Promise<void> {
  const ids = receipts.map(({ receiptId }) => receiptId);
  const known = await database.paymentAllocation.findMany({
    where: { OR: [{ receiptId: { in: ids } }, { id: { in: ids } }] },
    select: { id: true, receiptId: true, installmentId: true, creditFromId: true },
  });
  const owners = new Map(receipts.map(({ chargeId, receiptId }) => [receiptId, chargeId]));
  const foreign = known.some(
    (row) => owners.get(row.receiptId ?? row.id) !== (row.creditFromId ?? row.installmentId),
  );
  if (owners.size < receipts.length || foreign)
    throw conflict(
      "Este recebimento já foi usado em outra cobrança. Nada foi salvo; atualize a página e receba de novo.",
    );
}

/** The payment each receipt was last part of, standing or not. */
export async function receiptOrigins(
  database: FinanceDatabase,
  receipts: ChargeReceipt[],
): Promise<Map<string, ReceiptOrigin>> {
  const rows = await findAllocations(database, receipts);
  return new Map(rows.map((row) => [receiptOf(row), row.paymentEntry]));
}

type Line = { allocation: Found; cents: number };

async function reverse(
  { database, actor, text, today }: LedgerContext,
  input: { lines: Line[]; refund: LedgerContext["refunds"][number] | null },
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
      commandId,
      commandFingerprint: commandId,
      paymentEntryId: first.allocation.paymentEntryId,
      amountCents: lines.reduce((sum, { cents }) => sum + cents, 0),
      reason: text,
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
  for (const entryId of new Set(given.map(({ allocation }) => allocation.paymentEntryId)))
    await reverse(context, {
      lines: given.filter(({ allocation }) => allocation.paymentEntryId === entryId),
      refund,
    });
  return given.map(({ allocation }) => allocation.installmentId);
}

/**
 * Takes receipts off their charges, with what was written because of them. A correction leaves a
 * reversal and a new receipt with the same identity, so nothing that was recorded is erased.
 */
export async function takeBackReceipts(
  context: LedgerContext,
  receipts: ChargeReceipt[],
): Promise<void> {
  const { database, actor, now } = context;
  if (receipts.length === 0) return;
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
}
