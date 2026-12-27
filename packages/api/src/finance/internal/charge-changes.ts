import type { Prisma } from "@lazuli/db";
import type { GeneratedInstallment } from "@lazuli/domain";
import type { FinanceCancelChargeInput } from "@lazuli/validators";
import { TRPCError } from "@trpc/server";
import { lockStudents } from "../../students/lock.js";
import { badRequest, notFound } from "../../trpc/errors.js";
import { chargeDescription } from "./charge-source.js";
import { assertNoActivePayment } from "./material-cancellation.js";
import { lockInstallments } from "./payment-store.js";
import {
  assertBeneficiaryStudentsExist,
  generateOrderInstallments,
  orderScheduleData,
  orderSummarySelect,
  payerNameSelect,
  persistOrderSchedule,
  summarizeOrder,
  type OrderScheduleResult,
  type PayerName,
  type UpdateOrderInput,
} from "./orders.js";
import {
  ORDER_NOT_FOUND_MESSAGE,
  orderLocked,
  toDateOnly,
  toDateOnlyString,
  type FinanceDatabase,
} from "./shared.js";

/** Corrections of charges posted by `createOrder`: change the terms or remove with a reason. */

export type ChargeTerms = {
  principalAmountCents: number;
  installmentCount: number;
  firstDueDate: string;
  description: string | null;
};
/** `previous` is null when the request repeats what the charge already has. */
export type ChargeUpdate = OrderScheduleResult & { previous: ChargeTerms | null };
export type CancelledCharge = { orderId: string; contractId: string | null; cancelledAt: Date };

const PAID_CHARGE_MESSAGE =
  "Esta cobrança já tem pagamento registrado. Cancele o recebimento antes de alterar ou remover a cobrança.";

const chargeSelect = {
  ...orderSummarySelect,
  commandId: true,
  deletedAt: true,
  cancelledAt: true,
  cancelledCommandId: true,
  payer: { select: payerNameSelect },
  contract: {
    select: { payer: { select: payerNameSelect }, studentId: true, terminatedAt: true },
  },
  material: { select: { orderId: true } },
  beneficiaries: {
    where: { deletedAt: null },
    select: { id: true, orderId: true, studentId: true },
  },
  installments: {
    where: { deletedAt: null },
    orderBy: { sequenceNumber: "asc" },
    select: {
      id: true,
      orderId: true,
      sequenceNumber: true,
      amountCents: true,
      dueDate: true,
      waivedAt: true,
      _count: { select: { allocations: true, adjustments: true, agreements: true } },
    },
  },
} satisfies Prisma.OrderSelect;
type Charge = Prisma.OrderGetPayload<{ select: typeof chargeSelect }>;

/**
 * Same lock order as the other contract commands: contract, order, then installments. The charge
 * is read after the last lock, so a waiver or a discount saved meanwhile is never missed.
 */
async function lockCharge(database: FinanceDatabase, orderId: string): Promise<Charge> {
  const found = await database.order.findUnique({
    where: { id: orderId },
    select: { contractId: true },
  });
  if (!found) throw notFound(ORDER_NOT_FOUND_MESSAGE);
  if (found.contractId)
    await database.$queryRaw`SELECT id FROM "Contract" WHERE id = ${found.contractId}::uuid FOR UPDATE`;
  await database.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId}::uuid FOR UPDATE`;
  const lines = await database.installment.findMany({
    where: { orderId },
    select: { id: true },
  });
  await lockInstallments(
    database,
    lines.map((row) => row.id),
  );
  const charge = await database.order.findUnique({ where: { id: orderId }, select: chargeSelect });
  if (!charge || charge.deletedAt) throw notFound(ORDER_NOT_FOUND_MESSAGE);
  await assertPostedOnItsOwn(database, charge);
  return charge;
}

/** Contract tuition, books and the termination settlement have their own flows. */
async function assertPostedOnItsOwn(database: FinanceDatabase, charge: Charge): Promise<void> {
  if (charge.contractId) {
    if (charge.commandId) return;
    throw badRequest("Esta cobrança faz parte do contrato. Altere-a pelo contrato.");
  }
  if (charge.kind !== "OTHER" || charge.commandId) return;
  const settled = await database.contract.findFirst({
    where: { terminationSnapshot: { path: ["settlementOrderId"], equals: charge.id } },
    select: { id: true },
  });
  if (settled)
    throw badRequest("Esta cobrança é o acerto de uma rescisão e não pode ser alterada por aqui.");
}

async function assertChargeUnpaid(database: FinanceDatabase, charge: Charge): Promise<void> {
  await assertNoActivePayment(database, {
    installmentIds: charge.installments.map((row) => row.id).toSorted(),
    message: PAID_CHARGE_MESSAGE,
  });
}

export async function updateOrder(input: {
  database: FinanceDatabase;
  values: UpdateOrderInput;
  staffUserId: string;
}): Promise<ChargeUpdate> {
  const { database, values, staffUserId } = input;
  await lockChargeStudents(database, values);
  const charge = await lockCharge(database, values.orderId);
  if (charge.cancelledAt) throw orderLocked();
  assertNotBookSale(charge);
  await assertPartiesKept(database, { charge, values });
  const generated = generateOrderInstallments(values);
  const description = values.description === undefined ? charge.description : values.description;
  if (isUnchanged(charge, { values, generated, description })) {
    return {
      order: summarizeOrder(charge, payerOf(charge)),
      ...currentSchedule(charge),
      previous: null,
    };
  }
  assertSeen(charge, values.seen);
  const renamed = isUnchanged(charge, { values, generated, description: charge.description });
  if (!renamed) {
    await assertChargeUnpaid(database, charge);
    assertTermsOpen(charge);
    assertCountOpen(charge, generated.length);
  }
  const order = await database.order.update({
    where: { id: charge.id },
    data: {
      kind: values.kind,
      description,
      ...(!renamed && {
        ...orderScheduleData(values, generated),
        signedOrderArtifactId: values.signedOrderArtifactId ?? null,
      }),
      updatedById: staffUserId,
    },
    select: orderSummarySelect,
  });
  const schedule = renamed
    ? currentSchedule(charge)
    : await replaceSchedule({ database, charge, values, generated, staffUserId });
  return {
    order: summarizeOrder(order, payerOf(charge)),
    ...schedule,
    previous: chargeTerms(charge),
  };
}

function currentSchedule({
  installments,
  beneficiaries,
}: Charge): Pick<OrderScheduleResult, "installments" | "beneficiaries"> {
  return {
    installments: installments.map(({ id, orderId, sequenceNumber, amountCents, dueDate }) => ({
      id,
      orderId,
      sequenceNumber,
      amountCents,
      dueDate,
    })),
    beneficiaries,
  };
}

function chargeTerms(charge: Charge): ChargeTerms {
  return {
    principalAmountCents: charge.principalAmountCents,
    installmentCount: charge.installments.length,
    // A restructured contract may have removed every installment of a charge posted in it.
    firstDueDate: toDateOnlyString(charge.installments[0]?.dueDate ?? charge.startDate),
    description: chargeDescription(charge),
  };
}

/** The form was filled over these terms; anything else means someone saved in between. */
function assertSeen(charge: Charge, seen: UpdateOrderInput["seen"]): void {
  const current = chargeTerms(charge);
  const same =
    charge.kind === seen.kind &&
    studentOf(charge) === seen.beneficiaryStudentId &&
    current.principalAmountCents === seen.principalAmountCents &&
    current.installmentCount === seen.installmentCount &&
    (current.installmentCount === 0 || current.firstDueDate === seen.firstDueDate) &&
    current.description === seen.description;
  if (!same)
    throw new TRPCError({
      code: "CONFLICT",
      message:
        "Alguém alterou esta cobrança depois que você abriu a edição. Atualize a tela e confira os valores.",
    });
}

/** A book sale also keeps its price and scholarship, which this correction does not know. */
function assertNotBookSale(charge: Charge): void {
  if (charge.material)
    throw badRequest(
      "Esta cobrança é a venda de um livro. Para corrigi-la, cancele a venda e venda o livro de novo.",
    );
}

function payerOf(charge: Charge): PayerName {
  return charge.contract?.payer ?? charge.payer!;
}

function studentOf({ contract, beneficiaries }: Charge): string | null {
  return contract?.studentId ?? beneficiaries[0]?.studentId ?? null;
}

/** Without a contract, whoever has the charge and whoever gets it are held before the order. */
async function lockChargeStudents(
  database: FinanceDatabase,
  { orderId, beneficiaryStudentIds }: UpdateOrderInput,
): Promise<void> {
  const current = await database.orderBeneficiary.findMany({
    where: { orderId, order: { contractId: null } },
    select: { studentId: true },
  });
  if (current.length === 0) return;
  await lockStudents(database, [...current.map((row) => row.studentId), ...beneficiaryStudentIds]);
}

async function assertPartiesKept(
  database: FinanceDatabase,
  { charge, values }: { charge: Charge; values: UpdateOrderInput },
): Promise<void> {
  if (!charge.contract) {
    await assertBeneficiaryStudentsExist(database, values.beneficiaryStudentIds);
    return;
  }
  if (charge.contract.studentId !== values.beneficiaryStudentIds[0])
    throw badRequest("O contrato desta cobrança é de outro aluno.");
  // The kind decides the contract's rules, such as the single fee and the tuition discount.
  if (charge.kind !== values.kind)
    throw badRequest("Para mudar o tipo desta cobrança, remova-a e lance outra.");
}

function isUnchanged(
  charge: Charge,
  {
    values,
    generated,
    description,
  }: { values: UpdateOrderInput; generated: GeneratedInstallment[]; description: string | null },
): boolean {
  const sameOrder =
    charge.kind === values.kind &&
    charge.description === description &&
    charge.signedOrderArtifactId === (values.signedOrderArtifactId ?? null);
  const sameStudent = studentOf(charge) === values.beneficiaryStudentIds[0];
  return sameOrder && sameStudent && sameSchedule(charge, generated);
}

function sameSchedule(charge: Charge, generated: GeneratedInstallment[]): boolean {
  return (
    charge.installments.length === generated.length &&
    generated.every((row, index) => {
      const current = charge.installments[index]!;
      return (
        current.amountCents === row.amountCents && toDateOnlyString(current.dueDate) === row.dueDate
      );
    })
  );
}

/** A waiver, an adjustment or an agreement was decided over the current amount and date. */
function assertTermsOpen(charge: Charge): void {
  const decided = charge.installments.some(
    (row) => row.waivedAt !== null || row._count.adjustments > 0 || row._count.agreements > 0,
  );
  if (decided) throw orderLocked();
}

/** Reversed receipts still point to the installments, so another number cannot replace them. */
function assertCountOpen(charge: Charge, count: number): void {
  if (charge.installments.length === count) return;
  if (charge.installments.some((row) => row._count.allocations > 0))
    throw badRequest(
      "Esta cobrança já teve recebimento cancelado ou devolvido. Para mudar a quantidade de parcelas, remova-a e lance outra.",
    );
}

async function replaceSchedule(input: {
  database: FinanceDatabase;
  charge: Charge;
  values: UpdateOrderInput;
  generated: GeneratedInstallment[];
  staffUserId: string;
}): Promise<Pick<OrderScheduleResult, "installments" | "beneficiaries">> {
  const { database, charge, values, generated, staffUserId } = input;
  const beneficiaryStudentIds = charge.contract ? [] : values.beneficiaryStudentIds;
  await database.orderBeneficiary.deleteMany({ where: { orderId: charge.id } });
  if (charge.installments.length !== generated.length) {
    await database.installment.deleteMany({
      where: { id: { in: charge.installments.map((row) => row.id) } },
    });
    return persistOrderSchedule({
      database,
      orderId: charge.id,
      beneficiaryStudentIds,
      generatedInstallments: generated,
      staffUserId,
    });
  }
  const { beneficiaries } = await persistOrderSchedule({
    database,
    orderId: charge.id,
    beneficiaryStudentIds,
    generatedInstallments: [],
    staffUserId,
  });
  const installments = [];
  for (const [index, row] of generated.entries())
    installments.push(
      await database.installment.update({
        where: { id: charge.installments[index]!.id },
        data: {
          amountCents: row.amountCents,
          dueDate: toDateOnly(row.dueDate),
          // The reminder belonged to the previous date.
          overdueD30EmailSentAt: null,
          updatedById: staffUserId,
        },
        select: { id: true, orderId: true, sequenceNumber: true, amountCents: true, dueDate: true },
      }),
    );
  return { beneficiaries, installments };
}

/** Removes a charge without deleting rows; the same command returns the first removal. */
export async function cancelCharge(input: {
  database: FinanceDatabase;
  staffUserId: string;
  values: FinanceCancelChargeInput;
  now: Date;
}): Promise<CancelledCharge> {
  const { database, staffUserId, values, now } = input;
  await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${values.commandId}, 0))`;
  const charge = await lockCharge(database, values.orderId);
  const result = { orderId: charge.id, contractId: charge.contractId };
  if (charge.cancelledAt) {
    if (charge.cancelledCommandId === values.commandId)
      return { ...result, cancelledAt: charge.cancelledAt };
    throw badRequest("Esta cobrança já foi removida.");
  }
  await assertChargeUnpaid(database, charge);
  if (charge.contract?.terminatedAt && charge.installments.some((row) => row.waivedAt))
    throw badRequest("Esta cobrança entrou no acerto da rescisão e não pode ser removida.");
  await database.order.update({
    where: { id: charge.id },
    data: {
      cancelledAt: now,
      cancelledReason: values.reason,
      cancelledCommandId: values.commandId,
      updatedById: staffUserId,
    },
  });
  return { ...result, cancelledAt: now };
}
