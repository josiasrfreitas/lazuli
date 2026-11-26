import { expenseInstallments } from "@lazuli/domain";
import { TRPCError } from "@trpc/server";
import type { ExpenseInput } from "@lazuli/validators";
import { toDateOnly, toDateOnlyString, type FinanceDatabase } from "./shared.js";

type ExpenseSummary = { id: string; supplier: string; reason: string; amountCents: number };
export type ExpenseOperations = {
  suppliers(): Promise<{ name: string }[]>;
  createExpense(input: ExpenseInput): Promise<{ id: string }>;
  expenses(): Promise<(ExpenseSummary & { competence: string; createdAt: string })[]>;
  payables(
    expenseId?: string,
  ): Promise<(ExpenseSummary & { dueDate: string; openCents: number; competence: string })[]>;
};

export function expenseOperations(db: FinanceDatabase, staffUserId: string): ExpenseOperations {
  return {
    suppliers: () => db.supplier.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
    async createExpense(input: ExpenseInput) {
      const reasonText = input.reasonId
        ? (
            await db.expenseReason.findUnique({
              where: { id: input.reasonId },
              select: { name: true },
            })
          )?.name
        : input.reasonText;
      if (!reasonText) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Selecione um motivo disponível." });
      }
      const supplier = await db.supplier.upsert({
        where: { name: input.supplierName },
        create: { name: input.supplierName },
        update: { deletedAt: null },
        select: { id: true },
      });
      return db.expense.create({
        data: {
          supplierId: supplier.id,
          reasonText,
          reasonId: input.reasonId ?? null,
          createdById: staffUserId,
          competence: toDateOnly(input.competence + "-01"),
          amountCents: input.amountCents,
          installments: {
            create: expenseInstallments(input).map(({ amountCents, dueDate }) => ({
              dueDate: toDateOnly(dueDate),
              amountCents,
            })),
          },
        },
        select: { id: true },
      });
    },
    async expenses() {
      const rows = await db.expense.findMany({
        select: {
          id: true,
          supplier: { select: { name: true } },
          reasonText: true,
          amountCents: true,
          competence: true,
          createdAt: true,
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });
      return rows.map((row) => ({
        id: row.id,
        supplier: row.supplier.name,
        reason: row.reasonText,
        amountCents: row.amountCents,
        competence: toDateOnlyString(row.competence),
        createdAt: row.createdAt.toISOString(),
      }));
    },
    async payables(expenseId?: string) {
      const rows = await db.payableInstallment.findMany({
        where: {
          expense: { deletedAt: null },
          ...(expenseId ? { expenseId } : { amountCents: { gt: 0 } }),
        },
        select: {
          id: true,
          amountCents: true,
          dueDate: true,
          expense: {
            select: { supplier: { select: { name: true } }, reasonText: true, competence: true },
          },
        },
        orderBy: [{ dueDate: "asc" }, { id: "asc" }],
      });
      return rows.map((row) => ({
        id: row.id,
        supplier: row.expense.supplier.name,
        reason: row.expense.reasonText,
        amountCents: row.amountCents,
        openCents: row.amountCents,
        competence: toDateOnlyString(row.expense.competence),
        dueDate: toDateOnlyString(row.dueDate),
      }));
    },
  };
}
