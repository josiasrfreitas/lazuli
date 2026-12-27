import { randomUUID } from "node:crypto";
import { termOf, type TermName } from "@lazuli/domain/student-ledger";
import type { LedgerCharge, LedgerEnrollment } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import { saveSaleTotals } from "./restructure-sale.js";
import { numberByDueDate, saveOrder } from "./restructure-save.js";
import type { ChargePlan, LedgerContext } from "./student-ledger-context.js";
import { chargeTitle } from "./student-ledger-facts.js";
import { reopenBookSales, settleBookSales } from "./student-ledger-book-cancel.js";
import {
  assertTotal,
  createLedgerOrder,
  linkForPayer,
  NO_LINK,
  salesByCharge,
} from "./student-ledger-orders.js";
import { linkOf, recordEnrollment, type ChargeLink } from "./student-ledger-registration.js";
import { writeTerms } from "./student-ledger-terms.js";
import { toDateOnly } from "./shared.js";
import { confirmTreatment } from "./treatment-confirm.js";
import { previewTreatment } from "./treatment-preview.js";
import { undoTreatment } from "./treatment-undo.js";

type Row = { id: string; orderId: string };
type Change = { plan: ChargePlan; now: LedgerCharge; wanted: LedgerCharge };

const NOON = "T15:00:00Z";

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

/** Brings back the charges on record among these, numbered by date again. */
export async function restoreCharges(context: LedgerContext, ids: string[]): Promise<boolean> {
  const { database, actor } = context;
  const orderIds = new Set<string>();
  for (const id of ids) {
    const orderId = await restoreCharge(context, id);
    if (orderId) orderIds.add(orderId);
  }
  for (const orderId of orderIds)
    await numberByDueDate(database, { orderId, staffUserId: actor.id, previous: new Map() });
  return orderIds.size > 0;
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

async function openAgain(
  context: LedgerContext,
  { row, title }: { row: Row; title: string },
): Promise<void> {
  const { database, actor } = context;
  const { cancelledAt, _count } = await database.order.findUniqueOrThrow({
    where: { id: row.orderId },
    select: {
      cancelledAt: true,
      _count: { select: { installments: { where: { deletedAt: null } } } },
    },
  });
  if (cancelledAt) {
    if (_count.installments > 1)
      throw badRequest(`${title}: foi cancelada junto com outras e não volta sozinha.`);
    await database.order.update({
      where: { id: row.orderId },
      data: {
        cancelledAt: null,
        cancelledReason: null,
        cancelledCommandId: null,
        updatedById: actor.id,
      },
    });
  }
  await database.installment.update({
    where: { id: row.id },
    data: { waivedAt: null, waivedReason: null, updatedById: actor.id },
  });
}

async function cancel({ database, actor, now, text }: LedgerContext, row: Row): Promise<void> {
  await database.installment.update({
    where: { id: row.id },
    data: { waivedAt: now, waivedReason: text, updatedById: actor.id },
  });
}

/** More time keeps the interest until that day; taking it away brings the old date back. */
async function writeExtension(context: LedgerContext, change: Change): Promise<string> {
  const { database, actor, now: clock, text, today } = context;
  const { now, wanted } = change;
  const title = chargeTitle(now);
  if (now.extended && wanted.extended) {
    if (now.due !== wanted.due)
      throw badRequest(
        `${title}: tem prazo dado em ${now.extended.on.split("-").toReversed().join("/")}. Tire o prazo antes de mudar a data.`,
      );
    return now.due;
  }
  if (now.extended) {
    const agreement = await database.installmentAgreement.findFirstOrThrow({
      where: { installmentId: now.id, deletedAt: null },
      orderBy: { createdAt: "desc" },
      select: { id: true, previousDueDate: true },
    });
    await undoTreatment({
      database,
      actor,
      now: clock,
      values: { agreementId: agreement.id, reason: text },
    });
    return agreement.previousDueDate.toISOString().slice(0, now.due.length);
  }
  if (!wanted.extended) return now.due;
  const { on } = wanted.extended;
  if (on > today) throw badRequest(`${title}: o prazo não pode ser dado numa data futura.`);
  const request = {
    rows: [{ installmentId: now.id, reductionCents: 0, forgiveCharges: false }],
    newDueDate: wanted.due,
  };
  // Given on that day, so that redoing it later finds the same interest.
  const day = on === today ? clock : new Date(`${on}${NOON}`);
  const { version } = await previewTreatment(database, { values: request, now: day });
  await confirmTreatment({
    database,
    actor,
    now: day,
    values: { ...request, version, commandId: randomUUID(), reason: text },
  });
  return wanted.due;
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

/** The payer stays; a contract of someone else cannot take the charge. */
async function assertSamePayer(
  { database }: LedgerContext,
  input: { contractId: string; payerId: string; title: string },
): Promise<void> {
  const target = await database.contract.findUniqueOrThrow({
    where: { id: input.contractId },
    select: { payerId: true },
  });
  if (target.payerId !== input.payerId)
    throw badRequest(`${input.title}: a outra matrícula tem outro pagador.`);
}

async function chargePayer(
  { database }: LedgerContext,
  { row, title }: { row: Row; title: string },
): Promise<string> {
  const order = await database.order.findUniqueOrThrow({
    where: { id: row.orderId },
    select: {
      payerId: true,
      contract: { select: { payerId: true } },
      _count: { select: { installments: { where: { deletedAt: null } } } },
    },
  });
  if (order._count.installments > 1)
    throw badRequest(
      `${title}: faz parte de uma cobrança parcelada e não muda de matrícula sozinha.`,
    );
  return order.contract?.payerId ?? order.payerId!;
}

async function moveCharge(
  context: LedgerContext,
  { row, wanted, title }: { row: Row; wanted: LedgerCharge; title: string },
): Promise<void> {
  const { database, actor, studentId } = context;
  if (wanted.kind === "TUITION" || wanted.kind === "MATERIAL")
    throw badRequest(`${title}: mensalidade e livro não mudam de matrícula.`);
  const payerId = await chargePayer(context, { row, title });
  const { contractId, registrationId } = wanted.enrollmentId
    ? await linkOf(context, wanted.enrollmentId)
    : NO_LINK;
  const by = { updatedById: actor.id };
  if (contractId) {
    await assertSamePayer(context, { contractId, payerId, title });
    await database.orderBeneficiary.deleteMany({ where: { orderId: row.orderId } });
  }
  await database.order.update({
    where: { id: row.orderId },
    data: { contractId, registrationId, payerId: contractId ? null : payerId, ...by },
  });
  if (contractId) return;
  await database.orderBeneficiary.upsert({
    where: { orderId_studentId: { orderId: row.orderId, studentId } },
    create: { orderId: row.orderId, studentId, createdById: actor.id, ...by },
    update: { deletedAt: null, ...by },
  });
}

async function writeFields(
  { database, actor }: LedgerContext,
  { now, wanted }: Change,
): Promise<void> {
  const cents = wanted.cents - now.cents;
  const renamed = wanted.description !== now.description;
  if (cents === 0 && !renamed && wanted.past === now.past) return;
  if (wanted.cents <= 0) throw badRequest(`${chargeTitle(now)}: informe um valor maior que zero.`);
  await database.installment.update({
    where: { id: now.id },
    data: {
      ...(cents !== 0 && { amountCents: { increment: cents } }),
      ...(renamed && { description: wanted.description || null }),
      recordedLate: wanted.past,
      updatedById: actor.id,
    },
  });
}

const LOOSE_KINDS = new Set<LedgerCharge["kind"]>(["ENROLLMENT_FEE", "OTHER"]);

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
/** Everything of a charge but its money, which leaves before this and comes back after it. */
export async function changeCharge(
  context: LedgerContext,
  { plan, now, wanted }: Change,
): Promise<void> {
  const { database } = context;
  const title = chargeTitle(now);
  const { orderId } = await database.installment.findUniqueOrThrow({
    where: { id: now.id },
    select: { orderId: true },
  });
  const row = { id: now.id, orderId };
  await writeKind(context, { change: { plan, now, wanted }, orderId });
  if (now.canceled && !wanted.canceled) await openAgain(context, { row, title });
  if (now.enrollmentId !== wanted.enrollmentId) await moveCharge(context, { row, wanted, title });
  const from = await writeExtension(context, { plan, now, wanted });
  await writeDue(context, { id: now.id, from, to: wanted.due });
  await writeFields(context, { plan, now, wanted });
  if (!now.canceled && wanted.canceled) {
    if (wanted.receipts.length > 0) throw badRequest(`${title}: ${PAID_OR_GONE}`);
    await cancel(context, row);
  }
}

const TERMS: TermName[] = ["lateFee", "interest", "punctuality", "discount"];
const sameTerms = (
  left: { charge: LedgerCharge; enrollment: LedgerEnrollment | undefined },
  right: { charge: LedgerCharge; enrollment: LedgerEnrollment | undefined },
): boolean =>
  left.charge.cents === right.charge.cents &&
  TERMS.every(
    (name) =>
      termOf(left.charge, left.enrollment, name) === termOf(right.charge, right.enrollment, name),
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
async function refreshOrders(context: LedgerContext, orderIds: Set<string>): Promise<void> {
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

/** One charge; returns the order whose dates or total it changed. */
async function writeCharge(
  context: LedgerContext,
  { plan, ...owed }: { plan: ChargePlan } & Omit<NewOwed, "charge">,
): Promise<string | null> {
  const { id, now, wanted } = plan;
  if (!now) return wanted && createCharge(context, { charge: wanted, ...owed });
  const row = await context.database.installment.findUniqueOrThrow({
    where: { id },
    select: { id: true, orderId: true },
  });
  await (wanted ? changeCharge(context, { plan, now, wanted }) : removeCharge(context, row));
  return now.due === wanted?.due && now.cents === wanted.cents ? null : row.orderId;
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
    const orderId = await writeCharge(context, { plan, payerId, sale: sales.get(plan.id) });
    if (orderId) orders.add(orderId);
    const { now, wanted, enrollment } = plan;
    if (!wanted) continue;
    const known = now && { charge: now, enrollment: before.get(now.enrollmentId ?? "") };
    if (!known || !sameTerms(known, { charge: wanted, enrollment }))
      await writeTerms(context, { charge: wanted, enrollment, discounted: known });
  }
  await settleBookSales(context, { plans, reopened });
  await refreshOrders(context, orders);
}
