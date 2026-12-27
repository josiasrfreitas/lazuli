import { randomUUID } from "node:crypto";
import type { LedgerCharge } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import type { LedgerContext } from "./student-ledger-context.js";
import { createLedgerOrder, NO_LINK } from "./student-ledger-orders.js";
import { linkOf, type ChargeLink } from "./student-ledger-registration.js";

type Row = { id: string; orderId: string };
type Move = { row: Row; wanted: LedgerCharge; title: string };

/**
 * A charge canceled together with others comes back alone: each of the others is left canceled by
 * itself, as it was, and the sale stands again.
 */
export async function openAgain(context: LedgerContext, row: Row): Promise<void> {
  const { database, actor } = context;
  const { cancelledAt, cancelledReason } = await database.order.findUniqueOrThrow({
    where: { id: row.orderId },
    select: { cancelledAt: true, cancelledReason: true },
  });
  const by = { updatedById: actor.id };
  if (cancelledAt) {
    await database.installment.updateMany({
      where: { orderId: row.orderId, waivedAt: null, deletedAt: null },
      data: { waivedAt: cancelledAt, waivedReason: cancelledReason, ...by },
    });
    await database.order.update({
      where: { id: row.orderId },
      data: { cancelledAt: null, cancelledReason: null, cancelledCommandId: null, ...by },
    });
  }
  await database.installment.update({
    where: { id: row.id },
    data: { waivedAt: null, waivedReason: null, ...by },
  });
}

async function linkOfTarget(
  context: LedgerContext,
  { wanted, title, payerId }: Move & { payerId: string },
): Promise<ChargeLink> {
  if (!wanted.enrollmentId) return NO_LINK;
  const link = await linkOf(context, wanted.enrollmentId);
  if (!link.contractId) return link;
  const contract = await context.database.contract.findUniqueOrThrow({
    where: { id: link.contractId },
    select: { payerId: true, registrationId: true, payer: { select: { name: true } } },
  });
  if (contract.payerId === payerId) return link;
  // Whoever pays stays the same, so the charge goes to the enrollment and not to its contract.
  if (contract.registrationId) return { contractId: null, registrationId: contract.registrationId };
  throw badRequest(
    `${title}: nesta matrícula quem paga é ${contract.payer.name}, e a cobrança é de outra pessoa. Deixe sem matrícula ou lance de novo.`,
  );
}

type Target = { orderId: string; link: ChargeLink; payerId: string };

/** The whole order changes place, with its history, when nothing of it stays behind. */
async function moveOrder(
  { database, actor, studentId }: LedgerContext,
  { orderId, link, payerId }: Target,
): Promise<void> {
  const { contractId, registrationId } = link;
  const by = { updatedById: actor.id };
  if (contractId) await database.orderBeneficiary.deleteMany({ where: { orderId } });
  await database.order.update({
    where: { id: orderId },
    data: { contractId, registrationId, payerId: contractId ? null : payerId, ...by },
  });
  if (contractId) return;
  await database.orderBeneficiary.upsert({
    where: { orderId_studentId: { orderId, studentId } },
    create: { orderId, studentId, createdById: actor.id, ...by },
    update: { deletedAt: null, ...by },
  });
}

async function joinOrder({ database, actor }: LedgerContext, { id, orderId }: Row): Promise<void> {
  const { _max } = await database.installment.aggregate({
    where: { orderId, deletedAt: {} },
    _max: { sequenceNumber: true },
  });
  await database.installment.update({
    where: { id },
    data: { orderId, sequenceNumber: (_max.sequenceNumber ?? 0) + 1, updatedById: actor.id },
  });
}

/**
 * Takes a fee or a loose charge to another enrollment; returns the order it is in then. The
 * installments of one sale that move together stay one sale.
 */
export async function moveCharge(context: LedgerContext, move: Move): Promise<string> {
  const { row, wanted, title } = move;
  const { id, orderId } = row;
  if (wanted.kind === "TUITION" || wanted.kind === "MATERIAL")
    throw badRequest(`${title}: mensalidade e livro não mudam de matrícula.`);
  const key = `${orderId}>${wanted.enrollmentId ?? ""}`;
  const known = context.orders.get(key);
  if (known) {
    await joinOrder(context, { id, orderId: known });
    return known;
  }
  const { contract, _count, ...order } = await context.database.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      payerId: true,
      kind: true,
      description: true,
      contract: { select: { payerId: true } },
      _count: { select: { installments: { where: { deletedAt: null } } } },
    },
  });
  const payerId = contract?.payerId ?? order.payerId!;
  const link = await linkOfTarget(context, { ...move, payerId });
  if (_count.installments === 1) {
    await moveOrder(context, { orderId, link, payerId });
    return orderId;
  }
  const { due, cents } = wanted;
  const target = { ...order, link, payerId, due, cents, count: 1, commandId: randomUUID() };
  const apart = await createLedgerOrder(context, target);
  context.orders.set(key, apart);
  await joinOrder(context, { id, orderId: apart });
  return apart;
}
