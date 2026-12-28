import type { LedgerCharge } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import { settleRefund } from "./payment-cancellation.js";
import { followReceipt, ofReceipts, refundReceipt } from "./student-ledger-cancel.js";
import type { LedgerContext } from "./student-ledger-context.js";

type Receipt = LedgerCharge["receipts"][number];
type Side = { charges: LedgerCharge[] };
type Pair = { chargeId: string; before: Receipt; after: Receipt };

/** Receipts that only hold another amount than before: money given back, or that came back. */
function resized(now: Side, wanted: Side): Pair[] {
  const known = new Map(now.charges.map((row) => [row.id, row.receipts]));
  return wanted.charges.flatMap(({ id: chargeId, receipts }) =>
    receipts.flatMap((after) => {
      const before = known.get(chargeId)?.find(({ id }) => id === after.id);
      const same = before?.on === after.on && before.method === after.method;
      return before && same && before.cents !== after.cents ? [{ chargeId, before, after }] : [];
    }),
  );
}

async function giveBack(
  context: LedgerContext,
  { now, wanted }: { now: Side; wanted: Side },
): Promise<string[]> {
  const pairs = new Map(resized(now, wanted).map((pair) => [pair.before.id, pair]));
  const touched: string[] = [];
  for (const refund of context.refunds) {
    const pair = pairs.get(refund.receiptId);
    const left = pair ? pair.before.cents - pair.after.cents : 0;
    if (!pair || left <= 0 || left !== (refund.cents ?? pair.before.cents))
      throw badRequest(
        "O valor devolvido não bate com o que saiu do recebimento. Para corrigir a data ou a forma, salve a correção antes de devolver.",
      );
    touched.push(
      ...(await refundReceipt(context, {
        refund,
        paidOn: pair.before.on,
        chargeId: pair.chargeId,
      })),
    );
  }
  return touched;
}

type Found = {
  id: string;
  deletedAt: Date | null;
  allocations: {
    id: string;
    amountCents: number;
    paymentAllocationId: string;
    allocation: { installmentId: string };
  }[];
};

/**
 * The refunds that add up to the difference; none when they do not. Others may have been undone
 * before or after, so the fewest that fit are taken, and the newest among those.
 */
function explaining(rows: Found[], cents: number): Found[] {
  const sums = new Map<number, Found[]>([[0, []]]);
  for (const row of rows) {
    const given = row.allocations.reduce((sum, { amountCents }) => sum + amountCents, 0);
    // Only the sums from before this refund, or it would be taken twice.
    const before = [...sums];
    for (const [sum, chosen] of before) {
      const next = sum + given;
      const known = sums.get(next);
      if (next <= cents && (!known || known.length > chosen.length + 1))
        sums.set(next, [...chosen, row]);
    }
  }
  return sums.get(cents) ?? [];
}

/** Exactly the ones that were pointed at, and nothing when they are not what comes back. */
function pointedAt(rows: Found[], { ids, cents }: { ids: string[]; cents: number }): Found[] {
  const chosen = rows.filter(({ id }) => ids.includes(id));
  const given = chosen
    .flatMap(({ allocations }) => allocations)
    .reduce((sum, { amountCents }) => sum + amountCents, 0);
  if (chosen.length !== ids.length || given !== cents)
    throw badRequest("Esta devolução mudou em outra tela. Atualize a página e confira.");
  return chosen;
}

/** Undoing a refund takes it off the books as if it never was; redoing it brings the same back. */
async function flipRefunds(
  context: LedgerContext,
  { chargeId, before, after }: Pair,
): Promise<string[]> {
  const { database, now: clock } = context;
  const returned = after.cents - before.cents;
  const rows = await database.paymentReversal.findMany({
    where: {
      kind: "REFUND",
      deletedAt: returned > 0 ? null : { not: null },
      allocations: {
        some: {
          allocation: ofReceipts([{ chargeId, receiptId: after.id }]),
        },
      },
    },
    orderBy: returned > 0 ? { createdAt: "desc" } : { deletedAt: "desc" },
    select: {
      id: true,
      deletedAt: true,
      allocations: {
        select: {
          id: true,
          amountCents: true,
          paymentAllocationId: true,
          allocation: { select: { installmentId: true } },
        },
      },
    },
  });
  const ids = context.undoneRefunds;
  const chosen =
    ids.length > 0
      ? pointedAt(rows, { ids, cents: returned })
      : explaining(rows, Math.abs(returned));
  if (chosen.length === 0) return [];
  if (returned < 0)
    await followReceipt(context, {
      receipt: { chargeId, receiptId: after.id },
      lines: chosen.flatMap(({ id: paymentReversalId, allocations }) =>
        allocations.map(({ paymentAllocationId: allocationId, ...line }) => ({
          ...line,
          paymentReversalId,
          allocationId,
        })),
      ),
    });
  await database.paymentReversal.updateMany({
    where: { id: { in: chosen.map(({ id }) => id) }, deletedAt: {} },
    data: { deletedAt: returned > 0 ? clock : null },
  });
  return chosen.flatMap(({ allocations }) =>
    allocations.map(({ allocation }) => allocation.installmentId),
  );
}

/** One refund taken off by itself, with nothing else of the save moving money. */
function assertUndone(context: LedgerContext, { now, wanted }: { now: Side; wanted: Side }): void {
  if (context.undoneRefunds.length === 0) return;
  const pairs = resized(now, wanted);
  const [pair] = pairs;
  if (!pair || pairs.length > 1 || context.refunds.length > 0)
    throw badRequest("Desfaça uma devolução por vez, sem outra alteração junto.");
  const charge = now.charges.find(({ id }) => id === pair.chargeId);
  if (charge?.canceled)
    throw badRequest(
      "Esta cobrança está cancelada. Em Mudar a cobrança, use Reativar e depois desfaça a devolução.",
    );
}

/**
 * Undoing a receipt together with what was given back of it: neither of them ever was. A charge
 * that leaves again with a wrong record keeps both, because they did happen.
 */
async function dropWithReceipt(
  { database, reverting, closing, now: clock }: LedgerContext,
  { now, wanted }: { now: Side; wanted: Side },
): Promise<string[]> {
  if (!reverting) return [];
  const kept = new Map(wanted.charges.map(({ id, receipts }) => [id, receipts]));
  const charges = closing ? now.charges.filter(({ id }) => kept.has(id)) : now.charges;
  const gone = charges.flatMap(({ id: chargeId, receipts }) =>
    receipts
      .filter((row) => !kept.get(chargeId)?.some(({ id }) => id === row.id))
      .map(({ id: receiptId }) => ({ chargeId, receiptId })),
  );
  if (gone.length === 0) return [];
  const rows = await database.paymentReversal.findMany({
    where: { kind: "REFUND", allocations: { some: { allocation: ofReceipts(gone) } } },
    select: {
      id: true,
      allocations: { select: { allocation: { select: { installmentId: true } } } },
    },
  });
  await database.paymentReversal.updateMany({
    where: { id: { in: rows.map(({ id }) => id) } },
    data: { deletedAt: clock },
  });
  return rows.flatMap((row) => row.allocations.map(({ allocation }) => allocation.installmentId));
}

/** What held money above a charge comes back with the money. */
async function restoreHoldings(
  { database, actor }: LedgerContext,
  installmentIds: string[],
): Promise<void> {
  const holdings = await database.installment.findMany({
    where: { id: { in: installmentIds }, excessOfId: { not: null }, deletedAt: { not: null } },
    select: { id: true, orderId: true },
  });
  const back = { deletedAt: null, updatedById: actor.id };
  await database.installment.updateMany({
    where: { id: { in: holdings.map(({ id }) => id) }, deletedAt: {} },
    data: back,
  });
  await database.order.updateMany({
    where: { id: { in: holdings.map(({ orderId }) => orderId) }, deletedAt: {} },
    data: back,
  });
}

/**
 * Money given back keeps the receipt, its late fee and its interest: it did happen. Null when it
 * did not change; otherwise the charges it still has to be settled on, once they are written.
 */
export async function writeRefunds(
  context: LedgerContext,
  sides: { now: Side; wanted: Side }[],
): Promise<string[] | null> {
  const now = { charges: sides.flatMap((side) => side.now.charges) };
  const wanted = { charges: sides.flatMap((side) => side.wanted.charges) };
  assertUndone(context, { now, wanted });
  const settled = await giveBack(context, { now, wanted });
  const returned = await dropWithReceipt(context, { now, wanted });
  if (context.refunds.length === 0)
    for (const pair of resized(now, wanted)) {
      const isBack = pair.after.cents > pair.before.cents;
      (isBack ? returned : settled).push(...(await flipRefunds(context, pair)));
    }
  if (context.refunds.length === 0) await restoreHoldings(context, [...settled, ...returned]);
  if (settled.length + returned.length === 0) return null;
  const installmentIds = [...new Set(settled)];
  await settleRefund(context.database, { installmentIds, staffUserId: context.actor.id });
  // Money that comes back was of the charge as it was, and that comes back only after it.
  return [...new Set(returned)];
}
