import { z } from "zod";

const MAX_CENTS = 2_147_483_647;
const MAX_SUPPLIER_LENGTH = 200;
export const MAX_EXPENSE_REASON_LENGTH = 500;

export const expenseReasonSearchSchema = z
  .object({
    query: z.string().trim().max(MAX_EXPENSE_REASON_LENGTH),
  })
  .strict();
export const createExpenseReasonSchema = z
  .object({
    name: z.string().trim().min(1).max(MAX_EXPENSE_REASON_LENGTH),
    confirmSimilar: z.boolean().optional(),
  })
  .strict();

export const expenseInputSchema = z
  .object({
    supplierName: z.string().trim().min(1).max(MAX_SUPPLIER_LENGTH),
    reasonText: z.string().trim().min(1).max(MAX_EXPENSE_REASON_LENGTH).optional(),
    reasonId: z.string().uuid().optional(),
    amountCents: z.number().int().positive().max(MAX_CENTS),
    competence: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    dueDate: z.string().date(),
  })
  .strict()
  .refine((input) => (input.reasonId === undefined) !== (input.reasonText === undefined), {
    path: ["reasonId"],
    message: "Selecione um motivo ou escolha Outro.",
  });

export type ExpenseInput = z.infer<typeof expenseInputSchema>;
export type CreateExpenseReasonInput = z.infer<typeof createExpenseReasonSchema>;
