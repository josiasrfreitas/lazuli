import { createHash, randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { getStorage } from "@lazuli/storage";
import { saoPauloDateOnly } from "@lazuli/domain";
import type { OrderKind, TransactionClient } from "@lazuli/db";
import type { CardFeeBearer } from "@lazuli/domain";
import type { PaymentProofUpload } from "@lazuli/validators";
import type { Context, StaffUser } from "../trpc/context.js";
import { recordActivity } from "../activity/record.js";
import { payerSubject } from "../activity/subjects.js";
import { holdsCapability } from "../trpc/rbac.js";
import { toDateOnlyString } from "./internal/shared.js";
import {
  studentPaymentAllocationWhere,
  studentPaymentWhere,
} from "./internal/student-payments-query.js";

const PAYMENT_PAGE_SIZE = 20;
/** The class of a student's payments and refunds. */
const STUDENT_PAYMENTS = "contracts-receivables";

/**
 * The signed-in caller, when they hold the class the proof belongs to: contracts-receivables
 * for a student's payments and refunds, expenses for supplier payments.
 */
export function paymentProofStaff(
  ctx: Context,
  capability: "contracts-receivables" | "expenses",
): StaffUser {
  if (!ctx.staffUser)
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Entre no sistema novamente." });
  if (!holdsCapability(ctx.staffUser, capability))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Sem acesso aos comprovantes de pagamento.",
    });
  return ctx.staffUser;
}

export async function savePaymentProof(
  ctx: Context,
  { input, bytes }: { input: PaymentProofUpload; bytes: Buffer },
): Promise<{ id: string }> {
  const staffUser = paymentProofStaff(ctx, STUDENT_PAYMENTS);
  const payment = await ctx.db.paymentEntry.findFirst({
    where: { id: input.paymentEntryId, deletedAt: null },
    select: { id: true, payerId: true },
  });
  if (!payment) throw new TRPCError({ code: "NOT_FOUND", message: "Pagamento não encontrado." });
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const existing = await ctx.db.paymentProof.findUnique({ where: { id: input.id } });
  if (existing) {
    assertSameProof(existing, { input, sha256 });
    return { id: existing.id };
  }
  const storage = getStorage();
  const reference = await storage.put({
    key: `payment-proofs/${randomUUID()}`,
    bytes,
    contentType: input.contentType,
  });
  try {
    const saved = await ctx.db.$transaction(async (database) => {
      await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.id}, 0))`;
      const previous = await database.paymentProof.findUnique({ where: { id: input.id } });
      if (previous) {
        assertSameProof(previous, { input, sha256 });
        return false;
      }
      await database.paymentProof.create({
        data: { ...input, ...reference, sha256, uploadedById: staffUser.id },
      });
      await recordProofActivity(database, { ctx, staffUser, payerId: payment.payerId, input });
      return true;
    });
    if (!saved) await storage.remove(reference);
    return { id: input.id };
  } catch (error) {
    await storage.remove(reference).catch((): void => {});
    throw error;
  }
}

async function recordProofActivity(
  database: TransactionClient,
  {
    ctx,
    staffUser,
    payerId,
    input,
  }: { ctx: Context; staffUser: StaffUser; payerId: string; input: PaymentProofUpload },
): Promise<void> {
  await recordActivity(database, {
    context: { staffUser, now: ctx.now },
    action: "finance.attachPaymentProof",
    details: {
      subject: await payerSubject(database, payerId),
      description: `Comprovante: ${input.fileName}.`,
      deduplicationKey: `finance.attachPaymentProof:${input.id}`,
    },
  });
}

function assertSameProof(
  stored: { paymentEntryId: string; sha256: string; fileName: string; contentType: string },
  { input, sha256 }: { input: PaymentProofUpload; sha256: string },
): void {
  if (
    stored.paymentEntryId !== input.paymentEntryId ||
    stored.sha256 !== sha256 ||
    stored.fileName !== input.fileName ||
    stored.contentType !== input.contentType
  )
    throw new TRPCError({
      code: "CONFLICT",
      message: "Este envio já foi usado para outro comprovante.",
    });
}

type StudentPaymentsPage = {
  rows: Array<{
    id: string;
    date: string;
    amountCents: number;
    availableAmountCents: number;
    installments: Array<{ sequenceNumber: number; kind: OrderKind }>;
    reversals: Array<{
      id: string;
      kind: "CANCELLATION" | "REFUND";
      amountCents: number;
      occurredOn: string;
    }>;
    externalInstallments: number;
    cardFeeCents: number;
    cardFeeBearer: CardFeeBearer | null;
    payer: { name: string };
    paymentMethod: { name: string };
    thirdPartyName: string | null;
    proofs: Array<{ id: string; fileName: string; byteLength: number }>;
  }>;
  nextCursor: string | undefined;
};

export async function studentPayments(
  ctx: Context,
  input: { studentId: string; cursor?: string | undefined; withProofs?: boolean | undefined },
): Promise<StudentPaymentsPage> {
  paymentProofStaff(ctx, STUDENT_PAYMENTS);
  const rows = await ctx.db.paymentEntry.findMany({
    where: {
      ...studentPaymentWhere(input.studentId),
      ...(input.withProofs ? { proofs: { some: { deletedAt: null } } } : {}),
    },
    select: {
      id: true,
      date: true,
      amountCents: true,
      allocations: {
        where: studentPaymentAllocationWhere(input.studentId),
        select: {
          installment: {
            select: { sequenceNumber: true, order: { select: { kind: true } } },
          },
        },
      },
      reversals: {
        where: { deletedAt: null },
        select: { id: true, kind: true, amountCents: true, occurredOn: true },
      },
      externalInstallments: true,
      cardFeeCents: true,
      cardFeeBearer: true,
      payer: { select: { name: true } },
      paymentMethod: { select: { name: true } },
      thirdPartyName: true,
      proofs: {
        where: { deletedAt: null },
        select: { id: true, fileName: true, byteLength: true },
        orderBy: { createdAt: "asc" },
      },
    },
    orderBy: [{ date: "desc" }, { id: "desc" }],
    take: PAYMENT_PAGE_SIZE + 1,
    ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
  });
  const more = rows.length > PAYMENT_PAGE_SIZE;
  if (more) rows.pop();
  return {
    rows: rows.map(({ allocations, ...row }) => ({
      ...row,
      installments: allocations.map(({ installment }) => ({
        sequenceNumber: installment.sequenceNumber,
        kind: installment.order.kind,
      })),
      date: toDateOnlyString(row.date),
      availableAmountCents:
        row.amountCents -
        row.reversals.reduce((total, reversal) => total + reversal.amountCents, 0),
      reversals: row.reversals.map((reversal) => ({
        ...reversal,
        occurredOn: toDateOnlyString(reversal.occurredOn),
      })),
    })),
    nextCursor: more ? rows.at(-1)?.id : undefined,
  };
}

export async function installmentPayments(
  ctx: Context,
  installmentId: string,
): Promise<{
  rows: Array<{
    id: string;
    date: string;
    amountCents: number;
    originalAmountCents: number;
    method: string;
    payerName: string;
    thirdPartyName: string | null;
    externalInstallments: number;
    registeredBy: string | null;
    registeredOn: string;
    proofs: Array<{ id: string; fileName: string; byteLength: number }>;
  }>;
}> {
  paymentProofStaff(ctx, STUDENT_PAYMENTS);
  const allocations = await ctx.db.paymentAllocation.findMany({
    where: {
      installmentId,
      deletedAt: null,
      paymentEntry: { deletedAt: null },
    },
    select: {
      amountCents: true,
      reversals: {
        where: { deletedAt: null, reversal: { deletedAt: null } },
        select: { amountCents: true },
      },
      paymentEntry: {
        select: {
          id: true,
          date: true,
          createdAt: true,
          createdBy: { select: { name: true } },
          payer: { select: { name: true } },
          paymentMethod: { select: { name: true } },
          thirdPartyName: true,
          externalInstallments: true,
          proofs: {
            where: { deletedAt: null },
            select: { id: true, fileName: true, byteLength: true },
            orderBy: { createdAt: "asc" },
          },
        },
      },
    },
  });
  return {
    rows: allocations
      .map((allocation) => ({
        id: allocation.paymentEntry.id,
        date: toDateOnlyString(allocation.paymentEntry.date),
        amountCents:
          allocation.amountCents -
          allocation.reversals.reduce((total, reversal) => total + reversal.amountCents, 0),
        originalAmountCents: allocation.amountCents,
        method: allocation.paymentEntry.paymentMethod.name,
        payerName: allocation.paymentEntry.payer.name,
        thirdPartyName: allocation.paymentEntry.thirdPartyName,
        externalInstallments: allocation.paymentEntry.externalInstallments,
        registeredBy: allocation.paymentEntry.createdBy?.name ?? null,
        registeredOn: saoPauloDateOnly(allocation.paymentEntry.createdAt),
        proofs: allocation.paymentEntry.proofs,
      }))
      .toSorted(
        (left, right) => right.date.localeCompare(left.date) || right.id.localeCompare(left.id),
      ),
  };
}
