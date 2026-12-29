import { z } from "zod";
import { percentage } from "./finance-settings.js";
import { civilDateSchema } from "./civil-date.js";
import { contractMaterialInputSchema } from "./contracts.js";

const MAX_LINES = 120;
const MAX_CENTS = 2_147_483_647;
const MAX_REASON = 2000;
const MIN_REASON = 5;
const id = z.string().uuid();
const cents = z.number().int().positive().max(MAX_CENTS);
const scheduleLine = z.object({ dueDate: civilDateSchema, amountCents: cents.optional() }).strict();
const MAX_AGREEMENT = 5000;
const MAX_SHIFT_MONTHS = 60;
const LAST_DAY = 31;
/** Null leaves the contract without that term: nothing is worked out for it. Zero is a term. */
const termsPatch = z
  .object({
    interestRatePctMonthly: percentage.nullable(),
    fixedLateFeeCents: cents.or(z.literal(0)),
    cancellationFeePct: percentage,
    punctualityDiscountPct: percentage.nullable(),
    standardPunctualityDiscountPct: percentage,
    maximumDiscountPct: percentage,
    tuitionCeilingCents: cents,
    baseMonthlyAmountCents: cents,
    monthlyAmountCents: cents,
    scholarshipPct: percentage,
    scholarshipAgreement: z.string().trim().min(1).max(MAX_AGREEMENT).nullable(),
    /** Taken off every installment on any day; zero leaves the contract without it. */
    fixedDiscountCents: cents.or(z.literal(0)),
    /** The tuition is told by the total of the course, and the monthly amount is the average. */
    pricedByTotal: z.boolean(),
  })
  .partial()
  .strict()
  .refine(
    (patch) => Object.values(patch).some((value) => value !== undefined),
    "Informe as condições a alterar.",
  );
export type ContractTermsPatch = z.infer<typeof termsPatch>;
const operation = z.discriminatedUnion("type", [
  // From now on, overdue installments keep the old terms. For all, only settled ones do; sending
  // a term as it is today extends today's terms to the installments that had kept others.
  z
    .object({
      type: z.literal("SET_TERMS"),
      terms: termsPatch,
      scope: z.enum(["UPCOMING", "ALL"], {
        required_error: "Escolha se as condições valem daqui para a frente ou no contrato todo.",
      }),
      /**
       * The terms were written in reais: an installment with a term agreed only for it keeps that
       * one, and takes just the terms whose reais changed in the contract.
       */
      keepOwn: z.literal(true).optional(),
    })
    .strict(),
  z.object({ type: z.literal("REMOVE"), installmentId: id }).strict(),
  // `amountCents` is what it asks for, already without the fixed discount it takes, if any.
  z
    .object({
      type: z.literal("ADD"),
      orderId: id,
      dueDate: civilDateSchema,
      amountCents: cents,
      fixedDiscountCents: cents.optional(),
    })
    .strict(),
  // Keeps the installment, of tuition or of a book. Send what changes: `amountCents` is its new open principal.
  z
    .object({
      type: z.literal("MOVE"),
      installmentId: id,
      dueDate: civilDateSchema.optional(),
      amountCents: cents.optional(),
    })
    .strict(),
  // Moves the installment and every later unpaid one: by months, to another due day, or both.
  z
    .object({
      type: z.literal("SHIFT"),
      installmentId: id,
      months: z.number().int().min(-MAX_SHIFT_MONTHS).max(MAX_SHIFT_MONTHS).optional(),
      dueDay: z.number().int().min(1).max(LAST_DAY).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("REDISTRIBUTE"),
      installmentIds: z.array(id).min(1).max(MAX_LINES),
      totalCents: cents.optional(),
      schedule: z.array(scheduleLine).min(1).max(MAX_LINES),
    })
    .strict(),
  z
    .object({
      type: z.literal("ADD_MATERIAL"),
      firstDueDate: civilDateSchema,
      material: contractMaterialInputSchema.refine(
        (value) => !value.receivedMethod && Boolean(value.schedule),
        "Informe o plano de pagamento do material sem registrar recebimento.",
      ),
    })
    .strict(),
  z.object({ type: z.literal("CANCEL_MATERIAL"), orderId: id }).strict(),
]);

const previewFields = z
  .object({
    contractId: id,
    /** The new last day of the contract, later or earlier than the current one. */
    extendEndsOn: civilDateSchema.optional(),
    operations: z.array(operation).max(MAX_LINES),
  })
  .strict();
const NOTHING_TO_CHANGE = {
  path: ["operations"],
  message: "Informe uma alteração ou a nova data de término.",
};
function changesSomething(value: {
  operations: readonly object[];
  extendEndsOn?: string | undefined;
}): boolean {
  return value.operations.length > 0 || value.extendEndsOn !== undefined;
}

export const contractRestructurePreviewSchema = previewFields.refine(
  changesSomething,
  NOTHING_TO_CHANGE,
);

const reason = z
  .string()
  .trim()
  .min(MIN_REASON, "Informe o motivo do remanejamento.")
  .max(MAX_REASON);

/** Omit the reason only for one installment moved or removed, or one shift: the server says it. */
export const contractRestructureConfirmSchema = previewFields
  .extend({
    commandId: id,
    version: z.string().min(1),
    reason: reason.optional(),
  })
  .strict()
  .refine(changesSomething, NOTHING_TO_CHANGE);

export const contractRestructureUndoSchema = z
  .object({ contractId: id, restructureId: id, commandId: id, reason: reason.optional() })
  .strict();
export type ContractRestructureUndo = z.infer<typeof contractRestructureUndoSchema>;

export type ContractRestructurePreview = z.infer<typeof contractRestructurePreviewSchema>;
export type ContractRestructureConfirm = z.infer<typeof contractRestructureConfirmSchema>;
