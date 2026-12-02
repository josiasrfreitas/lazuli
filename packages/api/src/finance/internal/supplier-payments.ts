import { TRPCError } from "@trpc/server";
import type { SupplierPaymentInput } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import { payableBalances } from "./payable-balances.js";
import { toDateOnly, toDateOnlyString, type FinanceDatabase } from "./shared.js";

export async function recordSupplierPayment(
  db: FinanceDatabase,
  author: string,
  input: SupplierPaymentInput,
) {
  const { paymentId, paidOn, method, allocations } = input;
  // A retry must find its receipt even after its installments have been settled.
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${paymentId}, 0))`;
  const previous = await db.supplierPayment.findUnique({
    where: { id: paymentId },
    include: { allocations: true },
  });
  if (previous) {
    const amounts = new Map(previous.allocations.map((a) => [a.installmentId, a.amountCents]));
    if (
      previous.createdById !== author ||
      toDateOnlyString(previous.paidOn) !== paidOn ||
      previous.method !== method ||
      amounts.size !== allocations.length ||
      allocations.some((a) => amounts.get(a.installmentId) !== a.amountCents)
    ) {
      throw badRequest("Esta confirmação já foi usada com outros dados.");
    }
    return { id: previous.id };
  }

  const ids = allocations.map((a) => a.installmentId);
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
  if (rows.some((r) => r.supplierId !== supplierId))
    throw badRequest("Selecione parcelas do mesmo fornecedor.");
  const balances = new Map(rows.map((r) => [r.id, r.openCents]));
  if (allocations.some((a) => a.amountCents > (balances.get(a.installmentId) ?? 0))) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "O valor excede o saldo atual. Confira as parcelas e selecione novamente.",
    });
  }
  if (
    !(await db.paymentMethod.findFirst({
      where: { code: method, active: true },
      select: { id: true },
    }))
  )
    throw badRequest("Selecione uma forma de pagamento disponível.");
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

export async function supplierPaymentHistory(db: FinanceDatabase, installmentId: string) {
  const records = await db.supplierPayment.findMany({
    where: { allocations: { some: { installmentId, deletedAt: null } } },
    orderBy: [{ paidOn: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      paidOn: true,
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
  return records.map((p) => ({
    id: p.id,
    paidOn: toDateOnlyString(p.paidOn),
    method: p.paymentMethod.name,
    proof: p.proof && !p.proof.deletedAt ? { fileName: p.proof.fileName } : null,
    author: p.createdBy.name,
    totalCents: p.allocations.reduce((sum, a) => sum + a.amountCents, 0),
    allocations: p.allocations.map((a) => ({
      installmentId: a.installmentId,
      amountCents: a.amountCents,
      dueDate: toDateOnlyString(a.installment.dueDate),
      reason: a.installment.expense.reasonText,
    })),
  }));
}
