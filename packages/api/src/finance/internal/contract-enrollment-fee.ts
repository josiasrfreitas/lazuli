import type { Prisma } from "@lazuli/db";
import type { ContractEnrollmentFeeInput } from "@lazuli/validators";
import { badRequest, notFound } from "../../trpc/errors.js";
import { assertNoActivePayment } from "./material-cancellation.js";
import { remainingAllocationCents } from "./payment-net.js";
import { lockInstallments } from "./payment-store.js";
import { toDateOnly, toDateOnlyString, type FinanceDatabase } from "./shared.js";

type Fee = { amountCents: number; dueDate: string };
type ContractParties = { id: string; payerId: string; studentId: string };
export type EnrollmentFeeChange = {
  contractId: string;
  change: "ADDED" | "CHANGED" | "REMOVED" | "UNCHANGED";
  before: Fee | null;
  after: Fee | null;
};

/** Current and finished contracts take charges; a terminated one was already settled. */
export async function lockOpenContract(
  database: FinanceDatabase,
  contractId: string,
): Promise<ContractParties> {
  await database.$queryRaw`SELECT id FROM "Contract" WHERE id = ${contractId}::uuid FOR UPDATE`;
  const contract = await database.contract.findFirst({
    where: { id: contractId, deletedAt: null },
    select: { id: true, payerId: true, studentId: true, terminatedAt: true },
  });
  if (!contract) throw notFound("Contrato não encontrado.");
  if (contract.terminatedAt)
    throw badRequest("Este contrato foi rescindido. Lance a cobrança sem contrato.");
  return contract;
}

function activeFeeWhere(contractId: string): Prisma.OrderWhereInput {
  return { contractId, kind: "ENROLLMENT_FEE", deletedAt: null, cancelledAt: null };
}

export async function assertNoEnrollmentFee(
  database: FinanceDatabase,
  contractId: string,
): Promise<void> {
  const fee = await database.order.findFirst({
    where: activeFeeWhere(contractId),
    select: { id: true },
  });
  if (fee)
    throw badRequest("Este contrato já tem taxa de matrícula. Altere o valor ou o vencimento.");
}

const feeSelect = {
  id: true,
  principalAmountCents: true,
  installments: {
    where: { deletedAt: null },
    orderBy: { sequenceNumber: "asc" },
    select: {
      id: true,
      dueDate: true,
      waivedAt: true,
      _count: {
        select: {
          adjustments: { where: { deletedAt: null } },
          agreements: true,
        },
      },
      allocations: {
        where: { deletedAt: null, paymentEntry: { deletedAt: null } },
        select: {
          amountCents: true,
          reversals: {
            where: { deletedAt: null, reversal: { deletedAt: null } },
            select: { amountCents: true },
          },
        },
      },
    },
  },
} satisfies Prisma.OrderSelect;
type FeeOrder = Prisma.OrderGetPayload<{ select: typeof feeSelect }>;

/** Reads the fee after locking its installments, so a concurrent payment is never missed. */
async function lockFee(database: FinanceDatabase, contractId: string): Promise<FeeOrder | null> {
  const found = await database.order.findFirst({
    where: activeFeeWhere(contractId),
    orderBy: { createdAt: "asc" },
    select: { id: true, installments: { where: { deletedAt: null }, select: { id: true } } },
  });
  if (!found) return null;
  await lockInstallments(database, found.installments.map((row) => row.id).toSorted());
  return database.order.findUniqueOrThrow({ where: { id: found.id }, select: feeSelect });
}

/** Declares the fee the contract should have, so repeating the same request changes nothing. */
export async function setContractEnrollmentFee(input: {
  database: FinanceDatabase;
  values: ContractEnrollmentFeeInput;
  staffUserId: string;
  now: Date;
}): Promise<EnrollmentFeeChange> {
  const { database, values, staffUserId, now } = input;
  const { id: contractId } = await lockOpenContract(database, values.contractId);
  const order = await lockFee(database, contractId);
  const before = order && {
    amountCents: order.principalAmountCents,
    dueDate: toDateOnlyString(order.installments[0]!.dueDate),
  };
  const after = values.fee;
  const result = { contractId, before, after };
  if (!after) {
    if (!order) return { ...result, change: "UNCHANGED" };
    await assertNoActivePayment(database, {
      installmentIds: order.installments.map((row) => row.id),
      message:
        "Esta taxa de matrícula já tem pagamento registrado. Estorne o pagamento antes de remover a taxa.",
    });
    await database.order.update({
      where: { id: order.id },
      data: { cancelledAt: now, cancelledReason: values.reason!, updatedById: staffUserId },
    });
    return { ...result, change: "REMOVED" };
  }
  if (!order) {
    await database.order.create({
      data: {
        ...enrollmentFeeOrderData({ fee: after, staffUserId }),
        contract: { connect: { id: contractId } },
      },
    });
    return { ...result, change: "ADDED" };
  }
  if (before?.amountCents === after.amountCents && before.dueDate === after.dueDate)
    return { ...result, change: "UNCHANGED" };
  await changeFee(database, { order, fee: after, staffUserId });
  return { ...result, change: "CHANGED" };
}

async function changeFee(
  database: FinanceDatabase,
  { order, fee, staffUserId }: { order: FeeOrder; fee: Fee; staffUserId: string },
): Promise<void> {
  const [line, ...others] = order.installments;
  if (!line || others.length > 0)
    throw badRequest("Esta taxa foi dividida em parcelas. Remova a taxa e adicione outra.");
  if (line.waivedAt || line._count.adjustments > 0 || line._count.agreements > 0)
    throw badRequest(
      "Esta taxa tem dispensa, ajuste ou acordo registrado. Remova a taxa e adicione outra.",
    );
  const paidCents = line.allocations.reduce((sum, row) => sum + remainingAllocationCents(row), 0);
  if (fee.amountCents < paidCents)
    throw badRequest(
      "O novo valor é menor do que o já recebido. Estorne o pagamento antes de reduzir a taxa.",
    );
  const dueDate = toDateOnly(fee.dueDate);
  await database.installment.update({
    where: { id: line.id },
    data: { amountCents: fee.amountCents, dueDate, updatedById: staffUserId },
  });
  await database.order.update({
    where: { id: order.id },
    data: {
      principalAmountCents: fee.amountCents,
      startDate: dueDate,
      firstDueDate: dueDate,
      dueDay: dueDate.getUTCDate(),
      updatedById: staffUserId,
    },
  });
}

export function enrollmentFeeOrderData(input: {
  fee: Fee;
  staffUserId: string;
}): Prisma.OrderCreateWithoutContractInput {
  const { fee, staffUserId } = input;
  const dueDate = toDateOnly(fee.dueDate);
  return {
    kind: "ENROLLMENT_FEE",
    principalAmountCents: fee.amountCents,
    startDate: dueDate,
    dueDay: dueDate.getUTCDate(),
    firstDueDate: dueDate,
    installmentCount: 1,
    createdBy: { connect: { id: staffUserId } },
    updatedBy: { connect: { id: staffUserId } },
    installments: {
      create: {
        sequenceNumber: 1,
        amountCents: fee.amountCents,
        dueDate,
        createdById: staffUserId,
        updatedById: staffUserId,
      },
    },
  };
}
