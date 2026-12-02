import { addCalendarMonths, monthlyExpenseCount } from "@lazuli/domain";
import { z } from "zod";
import { financeInstallmentsPaginationPolicy } from "./pagination.js";
import { civilDateSchema } from "./civil-date.js";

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

const MAX_EXPENSE_INSTALLMENTS = 120;
const scheduleFields = z.object({
  amountCents: z.number().int().positive().max(MAX_CENTS),
  dueDate: z.string().date(),
  installmentCount: z
    .number({ invalid_type_error: "Informe uma quantidade inteira de parcelas." })
    .int("Informe uma quantidade inteira de parcelas.")
    .min(1, "Informe ao menos uma parcela.")
    .max(MAX_EXPENSE_INSTALLMENTS, `Informe até ${MAX_EXPENSE_INSTALLMENTS} parcelas.`)
    .default(1),
});

function validateSchedule(input: z.infer<typeof scheduleFields>, ctx: z.RefinementCtx): void {
  if (input.installmentCount > input.amountCents) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["installmentCount"],
      message: "Cada parcela precisa ter pelo menos R$ 0,01.",
    });
  }
  if (addCalendarMonths(input.dueDate, input.installmentCount - 1).length > "YYYY-MM-DD".length) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["dueDate"],
      message: "O último vencimento deve ter ano de quatro dígitos.",
    });
  }
}

export const expenseScheduleSchema = scheduleFields.superRefine(validateSchedule);

export const expenseInputSchema = scheduleFields
  .extend({
    commandId: z.string().uuid().optional(),
    cashPaidOn: civilDateSchema.optional(),
    recurrence: z
      .object({
        startsOn: civilDateSchema,
        endsOn: civilDateSchema.nullable(),
      })
      .strict()
      .optional(),
    supplierName: z.string().trim().min(1).max(MAX_SUPPLIER_LENGTH),
    reasonText: z.string().trim().min(1).max(MAX_EXPENSE_REASON_LENGTH).optional(),
    reasonId: z.string().uuid().optional(),
    competence: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  })
  .strict()
  .superRefine((input, ctx) => {
    const term = input.recurrence;
    if (!term) return validateSchedule(input, ctx);
    if (input.cashPaidOn || input.installmentCount !== 1)
      ctx.addIssue({
        code: "custom",
        path: ["recurrence"],
        message: "Informe somente as condições mensais da recorrência.",
      });
    if (term.endsOn && term.endsOn < term.startsOn)
      ctx.addIssue({
        code: "custom",
        path: ["recurrence", "endsOn"],
        message: "O fim da vigência deve ser igual ou posterior ao início.",
      });
    if (!term.startsOn.startsWith(input.competence + "-"))
      ctx.addIssue({
        code: "custom",
        path: ["competence"],
        message: "Use a competência inicial da vigência.",
      });
    const lastMonth = monthlyExpenseCount(term) - 1;
    if (
      [input.dueDate, term.startsOn].some(
        (date) =>
          date.startsWith("0000") ||
          addCalendarMonths(date, lastMonth).length > "YYYY-MM-DD".length,
      )
    )
      ctx.addIssue({
        code: "custom",
        path: ["dueDate"],
        message: "A previsão deve ter anos de 0001 a 9999.",
      });
  })
  .refine((input) => !input.cashPaidOn || input.commandId, {
    path: ["commandId"],
    message: "Informe o identificador da confirmação.",
  })
  .refine((input) => (input.reasonId === undefined) !== (input.reasonText === undefined), {
    path: ["reasonId"],
    message: "Selecione um motivo ou escolha Outro.",
  });

export type ExpenseInput = z.infer<typeof expenseInputSchema>;
export type CreateExpenseReasonInput = z.infer<typeof createExpenseReasonSchema>;

const listFields = {
  page: financeInstallmentsPaginationPolicy.pageSchema,
  pageSize: financeInstallmentsPaginationPolicy.pageSizeSchema,
  supplier: z.string().min(1).max(MAX_SUPPLIER_LENGTH).optional(),
  reason: z.string().min(1).max(MAX_EXPENSE_REASON_LENGTH).optional(),
};

export const expenseSortSchema = z.enum(["recentes", "antigas", "fornecedor", "competencia"]);
export const payableSortSchema = z.enum(["vencimento", "vencimento-desc"]);
export const payableStatusSchema = z.enum(["abertas", "quitadas", "todas"]);
export const expenseListSchema = z
  .object({
    ...listFields,
    sort: expenseSortSchema.default("recentes"),
  })
  .default({});
export const payableListSchema = z
  .object({
    ...listFields,
    expenseId: z.string().uuid().optional(),
    dueFrom: civilDateSchema.optional(),
    dueTo: civilDateSchema.optional(),
    status: payableStatusSchema.optional(),
    sort: payableSortSchema.default("vencimento"),
  })
  .refine(({ dueFrom, dueTo }) => !dueFrom || !dueTo || dueFrom <= dueTo, {
    path: ["dueTo"],
    message: "O fim do período deve ser igual ou posterior ao início.",
  });

export const expenseFilterOptionsSchema = z.object({
  field: z.enum(["supplier", "reason"]),
  query: z.string().trim().max(MAX_EXPENSE_REASON_LENGTH),
});
export type ExpenseListInput = z.infer<typeof expenseListSchema>;
export type PayableListInput = z.infer<typeof payableListSchema>;
export type ExpenseFilterOptionsInput = z.infer<typeof expenseFilterOptionsSchema>;

export const supplierPaymentSchema = z
  .object({
    paymentId: z.string().uuid(),
    paidOn: civilDateSchema,
    method: z.string().min(1),
    allocations: z
      .array(
        z
          .object({
            installmentId: z.string().uuid(),
            amountCents: z.number().int().positive().max(MAX_CENTS),
          })
          .strict(),
      )
      .min(1)
      .refine(
        (rows) => new Set(rows.map((row) => row.installmentId)).size === rows.length,
        "Cada parcela deve aparecer uma única vez.",
      ),
  })
  .strict();
export const supplierPaymentReversalSchema = z
  .object({
    paymentId: z.string().uuid(),
    reason: z
      .string()
      .trim()
      .min(1, "Informe o motivo.")
      .max(MAX_EXPENSE_REASON_LENGTH, `Use até ${MAX_EXPENSE_REASON_LENGTH} caracteres.`),
  })
  .strict();

export type SupplierPaymentReversalInput = z.infer<typeof supplierPaymentReversalSchema>;
export type SupplierPaymentInput = z.infer<typeof supplierPaymentSchema>;

const recurrenceMonth = z.object({
  expenseId: z.string().uuid(),
  competence: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
});
export const changeExpenseRecurrenceSchema = z.discriminatedUnion("action", [
  recurrenceMonth.extend({ action: z.literal("end") }).strict(),
  recurrenceMonth
    .extend({
      action: z.literal("adjust"),
      scope: z.enum(["month", "following"]),
      amountCents: scheduleFields.shape.amountCents,
    })
    .strict(),
]);
export type ChangeExpenseRecurrence = z.infer<typeof changeExpenseRecurrenceSchema>;
