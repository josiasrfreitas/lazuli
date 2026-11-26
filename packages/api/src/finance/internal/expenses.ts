import { expenseInstallments } from "@lazuli/domain";
import { TRPCError } from "@trpc/server";
import { listExpenses, listPayables, expenseFilterOptions } from "./expense-lists.js";
import type {
  ExpenseInput,
  ExpenseListInput,
  PayableListInput,
  ExpenseFilterOptionsInput,
} from "@lazuli/validators";
import { toDateOnly, type FinanceDatabase } from "./shared.js";

export type ExpenseOperations = {
  suppliers(): Promise<{ name: string }[]>;
  createExpense(input: ExpenseInput): Promise<{ id: string }>;
  expenses(input: ExpenseListInput): ReturnType<typeof listExpenses>;
  payables(input: PayableListInput): ReturnType<typeof listPayables>;
  expenseFilterOptions(input: ExpenseFilterOptionsInput): ReturnType<typeof expenseFilterOptions>;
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
    expenses: (input) => listExpenses(db, input),
    payables: (input) => listPayables(db, input),
    expenseFilterOptions: (input) => expenseFilterOptions(db, input),
  };
}
