import { createHash } from "node:crypto";
import {
  addCalendarMonths,
  generateInstallments,
  splitPrincipal,
  type GeneratedInstallment,
} from "@lazuli/domain";
import type { Order, Prisma } from "@lazuli/db";
import type {
  financeCreateOrderInputSchema,
  financeUpdateOrderInputSchema,
  z,
} from "@lazuli/validators";

import { createPayer } from "./payers.js";
import { TRPCError } from "@trpc/server";
import { lockCreationCommand } from "../../creation-command.js";
import { badRequest, notFound } from "../../trpc/errors.js";
import { assertNoEnrollmentFee, lockOpenContract } from "./contract-enrollment-fee.js";
import {
  orderLocked,
  ORDER_NOT_FOUND_MESSAGE,
  PAYER_NOT_FOUND_MESSAGE,
  STUDENT_NOT_FOUND_MESSAGE,
  toDateOnly,
  toDateOnlyString,
  type FinanceDatabase,
} from "./shared.js";

export type CreateOrderInput = z.infer<typeof financeCreateOrderInputSchema>;
export type UpdateOrderInput = z.infer<typeof financeUpdateOrderInputSchema>;

export type OrderSummary = {
  id: string;
  payerId: string;
  contractId: string | null;
  kind: Order["kind"];
  principalAmountCents: number;
  startDate: Date;
  dueDay: number;
  signedOrderArtifactId: string | null;
};

export type InstallmentSummary = {
  sequenceNumber: number;
  id: string;
  orderId: string;
  amountCents: number;
  dueDate: Date;
};

export type OrderBeneficiarySummary = {
  id: string;
  orderId: string;
  studentId: string;
};

export type OrderScheduleResult = {
  order: OrderSummary;
  installments: InstallmentSummary[];
  beneficiaries: OrderBeneficiarySummary[];
};

const orderSummarySelect = {
  id: true,
  payerId: true,
  contractId: true,
  kind: true,
  principalAmountCents: true,
  startDate: true,
  dueDay: true,
  signedOrderArtifactId: true,
} as const;

const installmentSummarySelect = {
  sequenceNumber: true,
  id: true,
  orderId: true,
  amountCents: true,
  dueDate: true,
} as const;

const beneficiarySummarySelect = {
  id: true,
  orderId: true,
  studentId: true,
} as const;

type CreateOrderRequest = {
  database: FinanceDatabase;
  values: CreateOrderInput;
  staffUserId: string;
};

/** Posts one charge. A linked charge takes payer and student from its contract. */
export async function createOrder(input: CreateOrderRequest): Promise<OrderScheduleResult> {
  const { database, values, staffUserId } = input;
  if (values.commandId) {
    await lockCreationCommand(database, values.commandId);
    const existing = await findOrderCommand(database, values);
    if (existing) return existing;
  }
  const { payerId, contractId } = await resolveOrderParties(input);
  const generatedInstallments = generateOrderInstallments(values);
  const order = await database.order.create({
    data: {
      ...(contractId ? { contractId } : { payerId }),
      kind: values.kind,
      ...orderScheduleData(values, generatedInstallments),
      signedOrderArtifactId: values.signedOrderArtifactId ?? null,
      ...(values.commandId && {
        commandId: values.commandId,
        commandFingerprint: orderFingerprint(values),
      }),
      createdById: staffUserId,
      updatedById: staffUserId,
    },
    select: orderSummarySelect,
  });

  const schedule = await persistOrderSchedule({
    database,
    orderId: order.id,
    // The contract already names the student; the database refuses a second source.
    beneficiaryStudentIds: contractId ? [] : values.beneficiaryStudentIds,
    generatedInstallments,
    staffUserId,
  });

  return { order: { ...order, payerId }, ...schedule };
}

function orderFingerprint(values: CreateOrderInput): string {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

async function findOrderCommand(
  database: FinanceDatabase,
  values: CreateOrderInput,
): Promise<OrderScheduleResult | null> {
  const existing = await database.order.findUnique({
    where: { commandId: values.commandId! },
    select: {
      ...orderSummarySelect,
      commandFingerprint: true,
      contract: { select: { payerId: true } },
      installments: { orderBy: { sequenceNumber: "asc" }, select: installmentSummarySelect },
      beneficiaries: { select: beneficiarySummarySelect },
    },
  });
  if (!existing) return null;
  const { commandFingerprint, contract, installments, beneficiaries, ...order } = existing;
  if (commandFingerprint !== orderFingerprint(values))
    throw new TRPCError({
      code: "CONFLICT",
      message: "Identidade de cobrança usada com dados diferentes.",
    });
  return {
    order: { ...order, payerId: contract?.payerId ?? order.payerId! },
    installments,
    beneficiaries,
  };
}

async function resolveOrderParties(
  input: CreateOrderRequest,
): Promise<{ payerId: string; contractId: string | null }> {
  const { database, values } = input;
  if (!values.contractId) {
    const payerId = await resolvePayerId(input);
    await assertBeneficiaryStudentsExist(database, values.beneficiaryStudentIds);
    return { payerId, contractId: null };
  }
  const contract = await lockOpenContract(database, values.contractId);
  if (contract.studentId !== values.beneficiaryStudentIds[0])
    throw badRequest("O contrato escolhido é de outro aluno.");
  // One fee per contract: it is printed in the document and edited in one place.
  if (values.kind === "ENROLLMENT_FEE") await assertNoEnrollmentFee(database, contract.id);
  return { payerId: contract.payerId, contractId: contract.id };
}

export async function updateOrder(input: {
  database: FinanceDatabase;
  values: UpdateOrderInput;
  staffUserId: string;
}): Promise<OrderScheduleResult> {
  const existingOrder = await loadEditableOrder(input.database, input.values.orderId);

  if (existingOrder === null) {
    throw notFound(ORDER_NOT_FOUND_MESSAGE);
  }

  if (existingOrder.contractId !== null) {
    throw orderLocked();
  }

  assertOrderEditable(existingOrder);
  await assertBeneficiaryStudentsExist(input.database, input.values.beneficiaryStudentIds);

  const generatedInstallments = generateOrderInstallments(input.values);

  const order = await input.database.order.update({
    where: { id: input.values.orderId },
    data: {
      kind: input.values.kind,
      ...orderScheduleData(input.values, generatedInstallments),
      signedOrderArtifactId: input.values.signedOrderArtifactId ?? null,
      updatedById: input.staffUserId,
    },
    select: orderSummarySelect,
  });

  await input.database.installment.deleteMany({ where: { orderId: order.id } });
  await input.database.orderBeneficiary.deleteMany({ where: { orderId: order.id } });

  const schedule = await persistOrderSchedule({
    database: input.database,
    orderId: order.id,
    beneficiaryStudentIds: input.values.beneficiaryStudentIds,
    generatedInstallments,
    staffUserId: input.staffUserId,
  });

  return { order: { ...order, payerId: order.payerId! }, ...schedule };
}

type ScheduleValues = Pick<
  CreateOrderInput,
  "principalAmountCents" | "installmentCount" | "firstDueDate" | "startDate" | "dueDay"
>;

function generateOrderInstallments(values: ScheduleValues): GeneratedInstallment[] {
  const { principalAmountCents, installmentCount, firstDueDate, startDate, dueDay } = values;
  if (firstDueDate)
    return splitPrincipal(principalAmountCents, installmentCount).map((amountCents, index) => ({
      sequenceNumber: index + 1,
      amountCents,
      dueDate: addCalendarMonths(firstDueDate, index),
    }));
  if (!startDate || dueDay === undefined) throw badRequest("Informe o primeiro vencimento.");
  return generateInstallments({
    principalAmountCents,
    installmentCount,
    startDate: toDateOnlyString(startDate),
    dueDay,
  });
}

function orderScheduleData(
  values: ScheduleValues,
  installments: GeneratedInstallment[],
): Pick<
  Prisma.OrderUncheckedCreateInput,
  "principalAmountCents" | "startDate" | "dueDay" | "firstDueDate" | "installmentCount"
> {
  const firstDueDate = toDateOnly(installments[0]!.dueDate);
  return {
    principalAmountCents: values.principalAmountCents,
    startDate: values.startDate ?? firstDueDate,
    dueDay: values.dueDay ?? firstDueDate.getUTCDate(),
    firstDueDate,
    installmentCount: installments.length,
  };
}

async function resolvePayerId(input: CreateOrderRequest): Promise<string> {
  const requested = input.values.payer;
  if (!requested) throw badRequest("Informe o pagador ou escolha um contrato.");
  if (requested.mode === "existing") {
    const payer = await input.database.payer.findUnique({
      where: { id: requested.payerId },
      select: { id: true },
    });

    if (payer === null) {
      throw notFound(PAYER_NOT_FOUND_MESSAGE);
    }

    return payer.id;
  }

  const payer = await createPayer({
    database: input.database,
    values: requested,
    staffUserId: input.staffUserId,
  });

  return payer.id;
}

async function assertBeneficiaryStudentsExist(
  database: FinanceDatabase,
  studentIds: string[],
): Promise<void> {
  const uniqueStudentIds = [...new Set(studentIds)];
  const foundStudents = await database.student.findMany({
    where: { id: { in: uniqueStudentIds } },
    select: { id: true },
  });

  if (foundStudents.length !== uniqueStudentIds.length) {
    throw notFound(STUDENT_NOT_FOUND_MESSAGE);
  }
}

async function persistOrderSchedule(input: {
  database: FinanceDatabase;
  orderId: string;
  beneficiaryStudentIds: string[];
  generatedInstallments: GeneratedInstallment[];
  staffUserId: string;
}): Promise<{
  beneficiaries: OrderBeneficiarySummary[];
  installments: InstallmentSummary[];
}> {
  const beneficiaries = await Promise.all(
    input.beneficiaryStudentIds.map((studentId) =>
      input.database.orderBeneficiary.create({
        data: {
          orderId: input.orderId,
          studentId,
          createdById: input.staffUserId,
          updatedById: input.staffUserId,
        },
        select: beneficiarySummarySelect,
      }),
    ),
  );

  const installments = await Promise.all(
    input.generatedInstallments.map((row) =>
      input.database.installment.create({
        data: {
          orderId: input.orderId,
          sequenceNumber: row.sequenceNumber,
          amountCents: row.amountCents,
          dueDate: toDateOnly(row.dueDate),
          createdById: input.staffUserId,
          updatedById: input.staffUserId,
        },
        select: installmentSummarySelect,
      }),
    ),
  );

  return { beneficiaries, installments };
}

type LoadedEditableOrder = {
  id: string;
  contractId: string | null;
  cancelledAt: Date | null;
  installments: Array<{
    waivedAt: Date | null;
    _count: { allocations: number; adjustments: number; agreements: number };
  }>;
};

async function loadEditableOrder(
  database: FinanceDatabase,
  orderId: string,
): Promise<LoadedEditableOrder | null> {
  return database.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      contractId: true,
      cancelledAt: true,
      installments: {
        select: {
          waivedAt: true,
          _count: {
            select: {
              allocations: true,
              adjustments: true,
              agreements: true,
            },
          },
        },
      },
    },
  });
}

function assertOrderEditable(order: LoadedEditableOrder): void {
  if (order.cancelledAt !== null) throw orderLocked();
  const hasFinancialActivity = order.installments.some(
    (installment) =>
      installment.waivedAt !== null ||
      installment._count.allocations > 0 ||
      installment._count.adjustments > 0 ||
      installment._count.agreements > 0,
  );

  if (hasFinancialActivity) {
    throw orderLocked();
  }
}
