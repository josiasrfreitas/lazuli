import { TRPCError } from "@trpc/server";
import { saoPauloDateOnly } from "@lazuli/domain";
import type { SupplierPaymentInput, SupplierPaymentReversalInput } from "@lazuli/validators";
import { badRequest, notFound } from "../../trpc/errors.js";
import { payableBalances } from "./payable-balances.js";
import { toDateOnly, toDateOnlyString, type FinanceDatabase } from "./shared.js";

type PaymentCommand = SupplierPaymentInput & { author: string };
type PreviousPayment = {
  id: string;
  createdById: string;
  paidOn: Date;
  method: string;
  allocations: SupplierPaymentInput["allocations"];
};

function confirmPaymentRetry(previous: PreviousPayment, command: PaymentCommand): { id: string } {
  const amounts = new Map(
    previous.allocations.map(({ installmentId, amountCents }) => [installmentId, amountCents]),
  );
  if (
    previous.createdById !== command.author ||
    toDateOnlyString(previous.paidOn) !== command.paidOn ||
    previous.method !== command.method ||
    amounts.size !== command.allocations.length ||
    command.allocations.some(
      ({ installmentId, amountCents }) => amounts.get(installmentId) !== amountCents,
    )
  ) {
    throw badRequest("Esta confirmação já foi usada com outros dados.");
  }
  return { id: previous.id };
}

async function supplierForPayment(
  db: FinanceDatabase,
  allocations: SupplierPaymentInput["allocations"],
): Promise<string> {
  const ids = allocations.map(({ installmentId }) => installmentId);
  // Stable lock order across overlapping payments. Read balances in the next statement
  // so READ COMMITTED includes allocations from any transaction we waited for.
  await db.$kysely
    .selectFrom("PayableInstallment")
    .select("id")
    .where("id", "in", ids)
    .orderBy("id")
    .forUpdate()
    .execute();
  const rows = await payableBalances(db)
    .select(["id", "supplierId", "openCents"])
    .where("id", "in", ids)
    .execute();
  const supplierId = rows[0]?.supplierId;
  if (!supplierId || rows.length !== ids.length)
    throw badRequest("Uma parcela selecionada está indisponível.");
  if (rows.some((row) => row.supplierId !== supplierId))
    throw badRequest("Selecione parcelas do mesmo fornecedor.");
  const balances = new Map(rows.map(({ id, openCents }) => [id, openCents]));
  if (
    allocations.some(
      ({ installmentId, amountCents }) => amountCents > (balances.get(installmentId) ?? 0),
    )
  ) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "O valor excede o saldo atual. Confira as parcelas e selecione novamente.",
    });
  }
  return supplierId;
}

export async function recordSupplierPayment(
  db: FinanceDatabase,
  command: PaymentCommand,
): Promise<{ id: string }> {
  const { paymentId, paidOn, method, allocations, author } = command;
  // A retry must find its receipt even after its installments have been settled.
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${paymentId}, 0))`;
  const previous = await db.supplierPayment.findUnique({
    where: { id: paymentId },
    include: { allocations: true },
  });
  if (previous) return confirmPaymentRetry(previous, command);

  const supplierId = await supplierForPayment(db, allocations);
  const paymentMethod = await db.paymentMethod.findFirst({
    where: { code: method, active: true },
    select: { id: true },
  });
  if (!paymentMethod) throw badRequest("Selecione uma forma de pagamento disponível.");
  return db.supplierPayment.create({
    data: {
      id: paymentId,
      supplierId,
      paidOn: toDateOnly(paidOn),
      method,
      createdById: author,
      allocations: { create: allocations },
    },
    select: { id: true },
  });
}

export async function reverseSupplierPayment(
  db: FinanceDatabase,
  { author, paymentId, reason, now }: SupplierPaymentReversalInput & { author: string; now: Date },
): Promise<{ id: string }> {
  // All histories target the same payment. A retry reads the winner after acquiring its lock.
  const payment = await db.$kysely
    .selectFrom("SupplierPayment")
    .select("id")
    .where("id", "=", paymentId)
    .where("deleted_at", "is", null)
    .forUpdate()
    .executeTakeFirst();
  if (!payment) throw notFound("Pagamento não encontrado.");
  const previous = await db.supplierPaymentReversal.findUnique({ where: { paymentId } });
  if (previous) {
    if (previous.createdById === author && previous.reason === reason) return { id: previous.id };
    throw new TRPCError({
      code: "CONFLICT",
      message: "Este pagamento já foi desfeito. Consulte o histórico.",
    });
  }
  return db.supplierPaymentReversal.create({
    data: { paymentId, reason, createdById: author, occurredOn: toDateOnly(saoPauloDateOnly(now)) },
    select: { id: true },
  });
}

type SupplierPaymentHistoryEntry = {
  id: string;
  paidOn: string;
  method: string;
  proof: { fileName: string } | null;
  author: string;
  reversal: { occurredOn: string; reason: string; author: string } | null;
  totalCents: number;
  allocations: { installmentId: string; amountCents: number; dueDate: string; reason: string }[];
};

export async function supplierPaymentHistory(
  db: FinanceDatabase,
  installmentId: string,
): Promise<SupplierPaymentHistoryEntry[]> {
  const records = await db.supplierPayment.findMany({
    where: { allocations: { some: { installmentId, deletedAt: null } } },
    orderBy: [{ paidOn: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      paidOn: true,
      reversal: {
        select: {
          occurredOn: true,
          reason: true,
          deletedAt: true,
          createdBy: { select: { name: true } },
        },
      },
      proof: { select: { fileName: true, deletedAt: true } },
      paymentMethod: { select: { name: true } },
      createdBy: { select: { name: true } },
      allocations: {
        where: { deletedAt: null },
        orderBy: [{ installment: { dueDate: "asc" } }, { installmentId: "asc" }],
        select: {
          installmentId: true,
          amountCents: true,
          installment: { select: { dueDate: true, expense: { select: { reasonText: true } } } },
        },
      },
    },
  });
  return records.map((record) => ({
    id: record.id,
    paidOn: toDateOnlyString(record.paidOn),
    method: record.paymentMethod.name,
    proof: record.proof && !record.proof.deletedAt ? { fileName: record.proof.fileName } : null,
    author: record.createdBy.name,
    reversal:
      record.reversal && !record.reversal.deletedAt
        ? {
            occurredOn: toDateOnlyString(record.reversal.occurredOn),
            reason: record.reversal.reason,
            author: record.reversal.createdBy.name,
          }
        : null,
    totalCents: record.allocations.reduce((sum, allocation) => sum + allocation.amountCents, 0),
    allocations: record.allocations.map((allocation) => ({
      installmentId: allocation.installmentId,
      amountCents: allocation.amountCents,
      dueDate: toDateOnlyString(allocation.installment.dueDate),
      reason: allocation.installment.expense.reasonText,
    })),
  }));
}
