import type { LedgerCharge } from "@lazuli/validators";
import { remainingAllocationCents } from "./payment-net.js";
import { assertStandsAgain } from "./student-ledger-books.js";
import type { ChargePlan, LedgerContext } from "./student-ledger-context.js";

const isKept = (side: LedgerCharge | null): boolean =>
  side !== null && side.canceled && side.bookKept === true;

/** The installments of books that are canceled, reactivated, forgiven or removed. */
const changedBooks = (plans: ChargePlan[]): string[] =>
  plans.flatMap(({ id, now, wanted }) =>
    now?.kind === "MATERIAL" &&
    (now.canceled !== wanted?.canceled || isKept(now) !== isKept(wanted))
      ? [id]
      : [],
  );

/**
 * A sale called off stands again while its installments change one by one. Each of them is left
 * canceled on its own, so only the wanted ones come back. Says when each sale was called off.
 */
export async function reopenBookSales(
  { database, actor }: LedgerContext,
  plans: ChargePlan[],
): Promise<Map<string, Date>> {
  const orders = await database.order.findMany({
    where: {
      cancelledAt: { not: null },
      installments: { some: { id: { in: changedBooks(plans) } } },
    },
    select: { id: true, cancelledAt: true, cancelledReason: true },
  });
  for (const { id, cancelledAt, cancelledReason } of orders) {
    await database.installment.updateMany({
      where: { orderId: id, waivedAt: null, deletedAt: null },
      data: { waivedAt: cancelledAt, waivedReason: cancelledReason, updatedById: actor.id },
    });
    await database.order.update({
      where: { id },
      data: {
        cancelledAt: null,
        cancelledReason: null,
        cancelledCommandId: null,
        updatedById: actor.id,
      },
    });
  }
  return new Map(orders.map(({ id, cancelledAt }) => [id, cancelledAt!]));
}

const receivedRows = {
  where: { deletedAt: null, paymentEntry: { deletedAt: null } },
  select: {
    amountCents: true,
    reversals: {
      where: { deletedAt: null, reversal: { deletedAt: null } },
      select: { amountCents: true },
    },
  },
} as const;

/**
 * With every installment canceled and nothing received, the sale itself is called off and the
 * student no longer has the book. Forgiving the debt of one of them keeps the book.
 */
export async function settleBookSales(
  context: LedgerContext,
  { plans, reopened }: { plans: ChargePlan[]; reopened: Map<string, Date> },
): Promise<void> {
  const { database, actor, now, text, closing } = context;
  const changed = changedBooks(plans);
  if (changed.length === 0) return;
  const kept = new Set(plans.filter(({ wanted }) => isKept(wanted)).map(({ id }) => id));
  await database.installment.updateMany({
    where: { id: { in: changed } },
    data: { bookKept: false },
  });
  await database.installment.updateMany({
    where: { id: { in: changed.filter((id) => kept.has(id)) } },
    data: { bookKept: true },
  });
  const orders = await database.order.findMany({
    where: { installments: { some: { id: { in: changed } } } },
    select: {
      id: true,
      installments: {
        where: { deletedAt: null },
        select: { waivedAt: true, bookKept: true, allocations: receivedRows },
      },
    },
    orderBy: { id: "asc" },
  });
  for (const { id, installments } of orders) {
    const calledOffAt = reopened.get(id);
    const calledOff =
      installments.length > 0 &&
      installments.every(
        ({ waivedAt, bookKept, allocations }) =>
          waivedAt !== null &&
          !bookKept &&
          allocations.every((row) => remainingAllocationCents(row) <= 0),
      );
    // An ending calls off its own books, and undoing it brings back exactly those.
    if (calledOff && closing) continue;
    if (calledOff)
      await database.order.update({
        where: { id },
        data: { cancelledAt: now, cancelledReason: text, updatedById: actor.id },
      });
    else if (calledOffAt) await assertStandsAgain(context, { orderId: id, calledOffAt });
  }
}
