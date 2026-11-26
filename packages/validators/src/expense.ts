import { z } from "zod";

const MAX_CENTS = 2_147_483_647;
const MAX_SUPPLIER_LENGTH = 200;
const MAX_REASON_LENGTH = 500;

export const expenseInputSchema = z
  .object({
    supplierName: z.string().trim().min(1).max(MAX_SUPPLIER_LENGTH),
    reasonText: z.string().trim().min(1).max(MAX_REASON_LENGTH),
    amountCents: z.number().int().positive().max(MAX_CENTS),
    competence: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    dueDate: z.string().date(),
  })
  .strict();

export type ExpenseInput = z.infer<typeof expenseInputSchema>;
