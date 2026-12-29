import { isPaid, termOf, type TermName } from "@lazuli/domain/student-ledger";
import type { LedgerCharge, LedgerEnrollment } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import { saveSaleTotals } from "./restructure-sale.js";
import { numberByDueDate, saveOrder } from "./restructure-save.js";
import { giveAgreement, takeAgreementsBack } from "./student-ledger-agreements.js";
import type { ChargePlan, LedgerContext } from "./student-ledger-context.js";
import { chargeTitle } from "./student-ledger-facts.js";
import { reopenBookSales, settleBookSales } from "./student-ledger-book-cancel.js";
import {
  assertTotal,
  createLedgerOrder,
  linkForPayer,
  salesByCharge,
} from "./student-ledger-orders.js";
import { moveCharge, openAgain } from "./student-ledger-move.js";
import { recordEnrollment, type ChargeLink } from "./student-ledger-registration.js";
import { writeTerms } from "./student-ledger-terms.js";
import { toDateOnly } from "./shared.js";

type Row = { id: string; orderId: string };
type Change = { now: LedgerCharge; wanted: LedgerCharge };

/** Brings back a charge that was removed, with everything it had; null when it never existed. */
async function restoreCharge(context: LedgerContext, id: string): Promise<string | null> {
  const { database, actor, studentId } = context;
  const row = await database.installment.findFirst({
    where: { id, deletedAt: {} },
    select: {
      deletedAt: true,
      orderId: true,
      order: {
        select: {
          contract: { select: { studentId: true } },
          beneficiaries: { select: { studentId: true } },
        },
      },
    },
  });
  if (!row) return null;
  const { contract, beneficiaries } = row.order;
  const owners = [contract?.studentId, ...beneficiaries.map((owner) => owner.studentId)];
  if (!row.deletedAt || !owners.includes(studentId))
    throw badRequest("Uma das cobranças novas já existe em outro lugar. Atualize a página.");
  const { _max } = await database.installment.aggregate({
    where: { orderId: row.orderId, deletedAt: {} },
    _max: { sequenceNumber: true },
  });
  const back = { deletedAt: null, updatedById: actor.id };
  await database.order.update({ where: { id: row.orderId }, data: back });
  await database.installment.update({
    where: { id },
    data: { ...back, sequenceNumber: (_max.sequenceNumber ?? 0) + 1 },
  });
  return row.orderId;
}

function assertNewCharge({ cents, extended, canceled }: LedgerCharge, title: string): void {
  if (cents <= 0) throw badRequest(`${title}: informe um valor maior que zero.`);
  if (extended || canceled) throw badRequest(`${title}: uma cobrança nova começa em aberto.`);
}

/** The order the contract's tuitions are in; without one, it comes with this charge. */
async function tuitionOrder(
  { database }: LedgerContext,
  { contractId }: ChargeLink,
): Promise<string | null> {
  if (!contractId) return null;
  const order = await database.order.findFirst({
    where: { contractId, kind: "TUITION", cancelledAt: null },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  return order?.id ?? null;
}

/** Installments of one fee or of one typed book are one order; anything else is so much each time. */
const sharedKey = ({ kind, enrollmentId, description }: LedgerCharge): string | null =>
  kind === "ENROLLMENT_FEE" || kind === "MATERIAL"
    ? [kind, enrollmentId ?? "", description].join("|")
    : null;

const sharedOrder = (charge: LedgerCharge, sale: { chargeIds: string[] } | undefined): string =>
  sale?.chargeIds[0] ?? sharedKey(charge) ?? charge.id;

type NewOwed = {
  charge: LedgerCharge;
  payerId: string | undefined;
  /** The sale it is an installment of, when it was said so. */
  sale: ReturnType<ReturnType<typeof salesByCharge>["get"]>;
};
const newOrder = ({
  charge: { due, cents },
  payerId,
  sale,
}: NewOwed): Pick<
  Parameters<typeof createLedgerOrder>[1],
  "payerId" | "due" | "cents" | "count" | "signedOrderArtifactId"
> => ({
  payerId,
  due,
  cents,
  count: 1,
  signedOrderArtifactId: sale?.signedOrderArtifactId,
});

async function tuitionOrderFor(
  context: LedgerContext,
  { link, ...owed }: NewOwed & { link: ChargeLink },
): Promise<string> {
  const known = await tuitionOrder(context, link);
  if (known) return known;
  const order = { ...newOrder(owed), kind: "TUITION" as const, description: null, link };
  // The first tuition of a contract is the contract's own.
  return createLedgerOrder(
    context,
    link.contractId ? order : { ...order, commandId: owed.charge.id },
  );
}

async function newOrderFor(context: LedgerContext, owed: NewOwed): Promise<string> {
  const { id, kind, description } = owed.charge;
  const link = await linkForPayer(context, owed.charge);
  if (kind === "TUITION") return tuitionOrderFor(context, { ...owed, link });
  return createLedgerOrder(context, {
    ...newOrder(owed),
    kind,
    description: description || null,
    link,
    commandId: id,
  });
}

/** Installments of one sale share its order; a fee or a typed book is one sale by itself. */
async function orderFor(context: LedgerContext, owed: NewOwed): Promise<string> {
  const { charge, sale } = owed;
  const shared = sharedOrder(charge, sale);
  const known = context.orders.get(charge.id) ?? context.orders.get(shared);
  if (known) return known;
  const orderId = await newOrderFor(context, owed);
  context.orders.set(shared, orderId);
  return orderId;
}

export async function createCharge(context: LedgerContext, owed: NewOwed): Promise<string> {
  const { database, actor } = context;
  const { charge } = owed;
  assertNewCharge(charge, chargeTitle(charge));
  const orderId = await orderFor(context, owed);
  const { _max } = await database.installment.aggregate({
    where: { orderId },
    _max: { sequenceNumber: true },
  });
  await database.installment.create({
    data: {
      id: charge.id,
      orderId,
      sequenceNumber: (_max.sequenceNumber ?? 0) + 1,
      amountCents: charge.cents,
      dueDate: toDateOnly(charge.due),
      ofDay: charge.ofDay ?? null,
      description: charge.description || null,
      recordedLate: charge.past,
      ...context.planned.get(charge.id),
      createdById: actor.id,
      updatedById: actor.id,
    },
  });
  return orderId;
}

export async function removeCharge(context: LedgerContext, row: Row): Promise<void> {
  const { database, actor, now } = context;
  await database.installment.update({
    where: { id: row.id },
    data: { deletedAt: now, updatedById: actor.id },
  });
}

async function cancel({ database, actor, now, text }: LedgerContext, row: Row): Promise<void> {
  await database.installment.update({
    where: { id: row.id },
    data: { waivedAt: now, waivedReason: text, updatedById: actor.id },
  });
}

async function writeDue(
  { database, actor }: LedgerContext,
  { id, from, to }: { id: string; from: string; to: string },
): Promise<void> {
  if (from === to) return;
  await database.installment.update({
    where: { id },
    data: { dueDate: toDateOnly(to), overdueD30EmailSentAt: null, updatedById: actor.id },
  });
}

async function writeFields(
  { database, actor }: LedgerContext,
  { now, wanted }: Change,
): Promise<void> {
  const cents = wanted.cents - now.cents;
  const renamed = wanted.description !== now.description;
  const held = wanted.ofDay !== now.ofDay;
  if (cents === 0 && !renamed && !held && wanted.past === now.past) return;
  if (wanted.cents <= 0) throw badRequest(`${chargeTitle(now)}: informe um valor maior que zero.`);
  await database.installment.update({
    where: { id: now.id },
    data: {
      ...(cents !== 0 && { amountCents: { increment: cents } }),
      // Empty is said apart from never written, which reads the name of the order.
      ...(renamed && { description: wanted.description }),
      ofDay: wanted.ofDay ?? null,
      recordedLate: wanted.past,
      updatedById: actor.id,
    },
  });
}

const LOOSE_KINDS = new Set<LedgerCharge["kind"]>(["ENROLLMENT_FEE", "OTHER"]);

/** The name of a single charge is the name of its order, which every other list reads. */
async function writeName(
  { database, actor }: LedgerContext,
  { change: { now, wanted }, orderId }: { change: Change; orderId: string },
): Promise<void> {
  const same = wanted.description === now.description && wanted.kind === now.kind;
  if (same || !LOOSE_KINDS.has(wanted.kind)) return;
  const others = await database.installment.count({
    where: { orderId, id: { not: now.id }, deletedAt: null },
  });
  if (others > 0) return;
  await database.order.update({
    where: { id: orderId },
    data: { description: wanted.description || null, updatedById: actor.id },
  });
}

/** Only a loose charge nobody paid changes kind; a contract's rules depend on the kind. */
async function writeKind(
  context: LedgerContext,
  { change: { now, wanted }, orderId }: { change: Change; orderId: string },
): Promise<void> {
  if (now.kind === wanted.kind) return;
  const { database, actor } = context;
  const order = await database.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      contractId: true,
      _count: { select: { installments: { where: { deletedAt: null } } } },
    },
  });
  const loose =
    LOOSE_KINDS.has(now.kind) &&
    LOOSE_KINDS.has(wanted.kind) &&
    now.enrollmentId === wanted.enrollmentId &&
    order.contractId === null &&
    order._count.installments === 1;
  if (!loose || now.receipts.length > 0 || wanted.receipts.length > 0)
    throw badRequest(
      `${chargeTitle(now)}: só uma cobrança única, sem contrato e sem recebimento, muda de tipo.`,
    );
  await database.order.update({
    where: { id: orderId },
    data: { kind: wanted.kind, updatedById: actor.id },
  });
}

const PAID_OR_GONE = "tem recebimento. Desfaça o recebimento antes de cancelar.";
/** What the charge is, its date and its amount. More time comes later, over the new amount. */
async function changeCharge(
  context: LedgerContext,
  { change, row }: { change: Change; row: Row },
): Promise<string | null> {
  const { now, wanted } = change;
  await writeKind(context, { change, orderId: row.orderId });
  if (now.canceled && !wanted.canceled) await openAgain(context, row);
  const orderId =
    now.enrollmentId === wanted.enrollmentId
      ? null
      : await moveCharge(context, { row, wanted, title: chargeTitle(now) });
  const from = await takeAgreementsBack(context, change);
  if (!wanted.extended) await writeDue(context, { id: now.id, from, to: wanted.due });
  await writeFields(context, change);
  await writeName(context, { change, orderId: orderId ?? row.orderId });
  return orderId;
}

/** What depends on the amount and the terms being the wanted ones already. */
async function closeCharge(
  context: LedgerContext,
  { change, row }: { change: Change; row: Row },
): Promise<void> {
  const { now, wanted } = change;
  await giveAgreement(context, change);
  if (now.canceled || !wanted.canceled) return;
  if (isPaid(wanted)) throw badRequest(`${chargeTitle(now)}: ${PAID_OR_GONE}`);
  await cancel(context, row);
}

const TERMS: TermName[] = ["lateFee", "interest", "punctuality", "discount"];
const sameTerms = (
  left: { charge: LedgerCharge; enrollment: LedgerEnrollment | undefined },
  right: { charge: LedgerCharge; enrollment: LedgerEnrollment | undefined },
): boolean =>
  left.charge.cents === right.charge.cents &&
  left.charge.discountTitle === right.charge.discountTitle &&
  TERMS.every(
    (name) =>
      termOf({ charge: left.charge, enrollment: left.enrollment }, name) ===
      termOf({ charge: right.charge, enrollment: right.enrollment }, name),
  );

/** The enrollments that charges and credits point to have to exist before them. */
async function recordTargets(context: LedgerContext, plans: ChargePlan[]): Promise<void> {
  const known = new Map<string, LedgerEnrollment>();
  for (const { wanted, enrollment } of plans)
    if (wanted && enrollment && !(wanted.kind === "TUITION" && enrollment.contractId))
      known.set(enrollment.id, enrollment);
  for (const enrollment of known.values()) await recordEnrollment(context, enrollment);
}

/** Orders keep their total, their numbering and their first date in step with the charges. */
export async function refreshOrders(context: LedgerContext, orderIds: Set<string>): Promise<void> {
  const { database, actor, now } = context;
  for (const orderId of [...orderIds].toSorted()) {
    const order = await database.order.findUniqueOrThrow({
      where: { id: orderId },
      select: {
        kind: true,
        contractId: true,
        dueDay: true,
        _count: { select: { installments: { where: { deletedAt: null } } } },
      },
    });
    // A sale without charges would count as a book given for free.
    const keepsEmpty = order.kind === "TUITION" && order.contractId !== null;
    if (order._count.installments === 0 && !keepsEmpty) {
      await database.order.update({
        where: { id: orderId },
        data: { deletedAt: now, updatedById: actor.id },
      });
      continue;
    }
    const written = { orderId, staffUserId: actor.id };
    await numberByDueDate(database, { ...written, previous: new Map() });
    const { _sum } = await database.installment.aggregate({
      where: { orderId },
      _sum: { amountCents: true },
    });
    assertTotal(_sum.amountCents ?? 0);
    await saveOrder(database, { ...written, dueDay: order.dueDay });
    if (order.kind === "MATERIAL") await saveSaleTotals(database, orderId);
  }
}

type Written = { plan: ChargePlan; known: Priced | null };
type Priced = { charge: LedgerCharge; enrollment: LedgerEnrollment | undefined };

async function writeAgreed(context: LedgerContext, { plan, known }: Written): Promise<void> {
  const { wanted, enrollment } = plan;
  if (wanted && (!known || !sameTerms(known, { charge: wanted, enrollment })))
    await writeTerms(context, { charge: wanted, enrollment, discounted: known });
}

/** Brings back the charges on record among these, and their orders are worth what they were. */
export async function restoreCharges(context: LedgerContext, ids: string[]): Promise<boolean> {
  const orderIds = new Set<string>();
  for (const id of ids) {
    const orderId = await restoreCharge(context, id);
    if (orderId) orderIds.add(orderId);
  }
  await refreshOrders(context, orderIds);
  return orderIds.size > 0;
}

/** One charge; returns the orders whose dates or total it changed. */
async function writeCharge(
  context: LedgerContext,
  { plan, known, ...owed }: Written & Omit<NewOwed, "charge">,
): Promise<string[]> {
  const { id, now, wanted } = plan;
  if (!now) {
    if (!wanted) return [];
    const orderId = await createCharge(context, { charge: wanted, ...owed });
    await writeAgreed(context, { plan, known });
    return [orderId];
  }
  const row = await context.database.installment.findUniqueOrThrow({
    where: { id },
    select: { id: true, orderId: true },
  });
  if (!wanted) {
    await removeCharge(context, row);
    return [row.orderId];
  }
  const change = { now, wanted };
  const movedTo = await changeCharge(context, { change, row });
  await writeAgreed(context, { plan, known });
  await closeCharge(context, { change, row });
  if (movedTo) return [row.orderId, movedTo];
  return now.due === wanted.due && now.cents === wanted.cents ? [] : [row.orderId];
}

/** The sales of the new charges, none of them above what one order holds. */
function newSales(context: LedgerContext, plans: ChargePlan[]): ReturnType<typeof salesByCharge> {
  const created = plans.flatMap(({ now, wanted }) => (!now && wanted ? [wanted] : []));
  const sales = salesByCharge(context, created);
  const totals = new Map<string, number>();
  for (const charge of created) {
    const order = sharedOrder(charge, sales.get(charge.id));
    totals.set(order, (totals.get(order) ?? 0) + charge.cents);
  }
  for (const total of totals.values()) assertTotal(total);
  return sales;
}

/** Creates, changes and removes charges. Their receipts were taken back, or never change here. */
export async function writeCharges(
  context: LedgerContext,
  input: {
    plans: ChargePlan[];
    before: Map<string, LedgerEnrollment>;
    payerId: string | undefined;
  },
): Promise<void> {
  const { plans, before, payerId } = input;
  const sales = newSales(context, plans);
  await recordTargets(context, plans);
  const reopened = await reopenBookSales(context, plans);
  const orders = new Set<string>();
  for (const plan of plans) {
    const { id, now } = plan;
    const known = now && { charge: now, enrollment: before.get(now.enrollmentId ?? "") };
    const written = await writeCharge(context, { plan, known, payerId, sale: sales.get(id) });
    for (const orderId of written) orders.add(orderId);
  }
  await settleBookSales(context, { plans, reopened });
  await refreshOrders(context, orders);
}
