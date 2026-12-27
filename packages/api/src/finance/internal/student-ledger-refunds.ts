import type { Prisma } from "@lazuli/db";
import type { LedgerCharge } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import { settleRefund } from "./payment-cancellation.js";
import { remainingAllocationCents } from "./payment-net.js";
import { toDateOnlyString } from "./shared.js";
import { NO_METHOD } from "./student-ledger-query.js";
import { ofReceipts, refundReceipt } from "./student-ledger-cancel.js";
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

const refundSelect = {
  id: true,
  deletedAt: true,
  occurredOn: true,
  refundMethod: true,
  refundReference: true,
  reason: true,
  allocations: {
    select: {
      amountCents: true,
      allocation: {
        select: {
          installmentId: true,
          amountCents: true,
          reversals: {
            where: { deletedAt: null, reversal: { deletedAt: null } },
            select: { amountCents: true },
          },
        },
      },
    },
  },
} as const;
type Found = Prisma.PaymentReversalGetPayload<{ select: typeof refundSelect }>;

/** The refunds that explain the difference, the newest first; none when they do not add up. */
function explaining(rows: Found[], cents: number): Found[] {
  let left = cents;
  const chosen: Found[] = [];
  for (const row of rows) {
    if (left <= 0) break;
    left -= row.allocations.reduce((sum, { amountCents }) => sum + amountCents, 0);
    chosen.push(row);
  }
  return left === 0 ? chosen : [];
}

/** Whether the entries it came from still hold the money; one entered again has others. */
const stillFits = ({ allocations }: Found): boolean =>
  allocations.every(
    ({ amountCents, allocation }) => remainingAllocationCents(allocation) >= amountCents,
  );

/** The same money given back on the same day, from the entries that the receipt has now. */
async function giveBackAgain(
  context: LedgerContext,
  { pair, rows }: { pair: Pair; rows: Found[] },
): Promise<string[]> {
  const { chargeId, before } = pair;
  const touched: string[] = [];
  for (const { occurredOn, refundMethod, refundReference, reason, allocations } of rows)
    touched.push(
      ...(await refundReceipt(context, {
        chargeId,
        paidOn: before.on,
        refund: {
          receiptId: before.id,
          on: toDateOnlyString(occurredOn),
          method: refundMethod ?? NO_METHOD,
          ...(refundReference !== null && { reference: refundReference }),
          ...(reason !== null && { reason }),
          cents: allocations.reduce((sum, { amountCents }) => sum + amountCents, 0),
        },
      })),
    );
  return touched;
}

/** Undoing a refund takes it off the books as if it never was; redoing it brings the same back. */
async function flipRefunds(context: LedgerContext, pair: Pair): Promise<string[]> {
  const { database, now: clock } = context;
  const { chargeId, before, after } = pair;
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
    select: refundSelect,
  });
  const chosen = explaining(rows, Math.abs(returned));
  if (chosen.length === 0) return [];
  if (returned < 0 && !chosen.every((row) => stillFits(row)))
    return giveBackAgain(context, { pair, rows: chosen });
  await database.paymentReversal.updateMany({
    where: { id: { in: chosen.map(({ id }) => id) }, deletedAt: {} },
    data: { deletedAt: returned > 0 ? clock : null },
  });
  return chosen.flatMap(({ allocations }) =>
    allocations.map(({ allocation }) => allocation.installmentId),
  );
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
  const settled = await giveBack(context, { now, wanted });
  const returned: string[] = [];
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
