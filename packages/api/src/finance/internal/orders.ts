import { createHash } from "node:crypto";
import {
  addCalendarMonths,
  generateInstallments,
  manyInstallments,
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
import { lockStudents } from "../../students/lock.js";
import { badRequest, notFound } from "../../trpc/errors.js";
import { chargeDescription } from "./charge-source.js";
import { assertNoEnrollmentFee, lockContract } from "./contract-enrollment-fee.js";
import {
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
  /** Shown back, because the payer may be the relative of another student. */
  payerName: string;
  contractId: string | null;
  kind: Order["kind"];
  principalAmountCents: number;
  startDate: Date;
  dueDay: number;
  signedOrderArtifactId: string | null;
  /** Always filled when the kind is OTHER. */
  description: string | null;
  /** Something unusual to show staff; the charge was accepted all the same. */
  notice: string | null;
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

export const orderSummarySelect = {
  id: true,
  payerId: true,
  contractId: true,
  kind: true,
  principalAmountCents: true,
  startDate: true,
  dueDay: true,
  installmentCount: true,
  firstDueDate: true,
  signedOrderArtifactId: true,
  description: true,
} as const;
type LoadedOrder = Prisma.OrderGetPayload<{ select: typeof orderSummarySelect }>;

export type PayerName = { id: string; name: string };
export const payerNameSelect = { id: true, name: true } as const;

export function summarizeOrder(order: LoadedOrder, payer: PayerName): OrderSummary {
  return {
    id: order.id,
    payerId: payer.id,
    payerName: payer.name,
    contractId: order.contractId,
    kind: order.kind,
    principalAmountCents: order.principalAmountCents,
    startDate: order.startDate,
    dueDay: order.dueDay,
    signedOrderArtifactId: order.signedOrderArtifactId,
    description: chargeDescription(order),
    notice:
      manyInstallments({
        installmentCount: order.installmentCount ?? 1,
        firstDueDate: toDateOnlyString(order.firstDueDate ?? order.startDate),
      })?.notice ?? null,
  };
}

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
  await lockCreationCommand(database, values.commandId);
  const existing = await findOrderCommand(database, values);
  if (existing) return existing;
  const { payer, contractId } = await resolveOrderParties(input);
  const generatedInstallments = generateOrderInstallments(values);
  const order = await database.order.create({
    data: {
      ...(contractId ? { contractId } : { payerId: payer.id }),
      kind: values.kind,
      description: values.description ?? null,
      ...orderScheduleData(values, generatedInstallments),
      signedOrderArtifactId: values.signedOrderArtifactId ?? null,
      commandId: values.commandId,
      commandFingerprint: orderFingerprint(values),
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

  return { order: summarizeOrder(order, payer), ...schedule };
}

function orderFingerprint(values: CreateOrderInput): string {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

async function findOrderCommand(
  database: FinanceDatabase,
  values: CreateOrderInput,
): Promise<OrderScheduleResult | null> {
  const existing = await database.order.findUnique({
    where: { commandId: values.commandId },
    select: {
      ...orderSummarySelect,
      commandFingerprint: true,
      cancelledAt: true,
      payer: { select: payerNameSelect },
      contract: { select: { payer: { select: payerNameSelect } } },
      installments: { orderBy: { sequenceNumber: "asc" }, select: installmentSummarySelect },
      beneficiaries: { select: beneficiarySummarySelect },
    },
  });
  if (!existing) return null;
  const {
    commandFingerprint,
    cancelledAt,
    payer,
    contract,
    installments,
    beneficiaries,
    ...order
  } = existing;
  if (commandFingerprint !== orderFingerprint(values))
    throw new TRPCError({
      code: "CONFLICT",
      message: "Identidade de cobrança usada com dados diferentes.",
    });
  if (cancelledAt)
    throw new TRPCError({
      code: "CONFLICT",
      message: "Esta cobrança já foi lançada e depois removida. Para cobrar de novo, lance outra.",
    });
  return {
    order: summarizeOrder(order, contract?.payer ?? payer!),
    installments,
    beneficiaries,
  };
}

async function resolveOrderParties(
  input: CreateOrderRequest,
): Promise<{ payer: PayerName; contractId: string | null }> {
  const { database, values } = input;
  if (!values.contractId) {
    await lockStudents(database, values.beneficiaryStudentIds);
    const payer = await resolvePayer({ ...input, payer: values.payer });
    await assertBeneficiaryStudentsExist(database, values.beneficiaryStudentIds);
    return { payer, contractId: null };
  }
  const contract = await lockContract(database, values.contractId);
  if (contract.studentId !== values.beneficiaryStudentIds[0])
    throw badRequest("O contrato escolhido é de outro aluno.");
  // One fee per contract: it is printed in the document and edited in one place.
  if (values.kind === "ENROLLMENT_FEE") await assertNoEnrollmentFee(database, contract.id);
  return { payer: contract.payer, contractId: contract.id };
}

type ScheduleValues = Pick<
  CreateOrderInput,
  "principalAmountCents" | "installmentCount" | "firstDueDate" | "startDate" | "dueDay"
>;

export function generateOrderInstallments(values: ScheduleValues): GeneratedInstallment[] {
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

export function orderScheduleData(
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

/** The payer of a charge without a contract: one already on record, or a new one. */
export async function resolvePayer(input: {
  database: FinanceDatabase;
  payer: CreateOrderInput["payer"];
  staffUserId: string;
}): Promise<PayerName> {
  const { payer: requested } = input;
  if (!requested) throw badRequest("Informe o pagador ou escolha um contrato.");
  if (requested.mode === "existing") {
    const payer = await input.database.payer.findUnique({
      where: { id: requested.payerId },
      select: payerNameSelect,
    });

    if (payer === null) {
      throw notFound(PAYER_NOT_FOUND_MESSAGE);
    }

    return payer;
  }

  return createPayer({
    database: input.database,
    values: requested,
    staffUserId: input.staffUserId,
  });
}

export async function assertBeneficiaryStudentsExist(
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

export async function persistOrderSchedule(input: {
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
