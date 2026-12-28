import { namesakeSchema } from "./namesake.js";
import { civilDateSchema } from "./civil-date.js";
import { z } from "zod";

import {
  dateOnlyInputSchema,
  documentTypeSchema,
  DOCUMENT_NUMBER_REQUIRES_TYPE_MESSAGE,
} from "./student.js";
import {
  financeInstallmentsPaginationPolicy,
  financeOverduePaginationPolicy,
  paginationResultFields,
} from "./pagination.js";

const REQUIRED_TEXT_MESSAGE = "Campo obrigatorio.";
const INVALID_ORDER_ID_MESSAGE = "Identificador de pedido invalido.";
const INVALID_PAYER_ID_MESSAGE = "Identificador de pagador invalido.";
const INVALID_INSTALLMENT_ID_MESSAGE = "Identificador de parcela invalido.";

const FINANCE_DUE_DAY_FIFTH = 5;
const FINANCE_DUE_DAY_TENTH = 10;
const FINANCE_DUE_DAY_FIFTEENTH = 15;
const FINANCE_DUE_DAY_TWENTIETH = 20;
const FINANCE_DUE_DAY_TWENTY_FIFTH = 25;
const MAX_PAYMENT_METHOD_CODE_LENGTH = 64;
export const MAX_PAYMENT_METHOD_NAME_LENGTH = 60;

const MAX_PERSISTED_AMOUNT_CENTS = 2_147_483_647;

const requiredText = z.string().trim().min(1, REQUIRED_TEXT_MESSAGE);
const optionalText = z.string().trim().min(1, REQUIRED_TEXT_MESSAGE).nullish();

export const orderKindSchema = z.enum(["TUITION", "ENROLLMENT_FEE", "MATERIAL", "OTHER"]);
/** Stable catalog code; existence and availability are checked by the API. */
export const paymentMethodSchema = z
  .string()
  .min(1)
  .max(MAX_PAYMENT_METHOD_CODE_LENGTH)
  .regex(/^[A-Z][A-Z0-9_]*$/u);

export function capitalizePaymentMethodName(value: string): string {
  return value.replace(/\p{L}/u, (letter) => letter.toLocaleUpperCase("pt-BR"));
}

export const financeCreatePaymentMethodInputSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Informe o nome da forma de pagamento.")
      .max(MAX_PAYMENT_METHOD_NAME_LENGTH, "Use até 60 caracteres.")
      .regex(/\p{L}/u, "Informe um nome com letras.")
      .transform((value) => capitalizePaymentMethodName(value.replaceAll(/\s+/gu, " "))),
  })
  .strict();

export const financeInstallmentViewSchema = z.enum(["all", "paid", "overdue", "grouped"]);
export const financeInstallmentStatusSchema = z.enum([
  "WAIVED",
  "PAID",
  "OVERDUE",
  "DUE_THIS_MONTH",
  "UPCOMING",
]);

export const FINANCE_INSTALLMENTS_PAGE_SIZE = financeInstallmentsPaginationPolicy.defaultPageSize;
export const FINANCE_INSTALLMENTS_PAGE_SIZE_OPTIONS =
  financeInstallmentsPaginationPolicy.pageSizeOptions;
export const FINANCE_OVERDUE_PAYERS_PAGE_SIZE = financeOverduePaginationPolicy.defaultPageSize;
const FINANCE_INSTALLMENTS_SEARCH_MAX_LENGTH = 80;

export const financeInstallmentsInputSchema = z
  .object({
    view: financeInstallmentViewSchema.default("all"),
    studentId: z.string().uuid().optional(),
    /** Who pays: exactly this person, homonyms apart. */
    payerId: z.string().uuid().optional(),
    /** Only the charges of this contract, for the student hub. */
    contractId: z.string().uuid().optional(),
    /** The student screen can choose its initial filter without waiting for a summary. */
    studentFilter: z.enum(["auto", "all", "overdue", "paid"]).optional(),
    page: financeInstallmentsPaginationPolicy.pageSchema,
    pageSize: financeInstallmentsPaginationPolicy.pageSizeSchema,
    search: z.string().trim().max(FINANCE_INSTALLMENTS_SEARCH_MAX_LENGTH).optional(),
    statuses: z
      .array(financeInstallmentStatusSchema)
      .max(financeInstallmentStatusSchema.options.length)
      .optional(),
    origins: z.array(orderKindSchema).max(orderKindSchema.options.length).optional(),
    dueFrom: civilDateSchema.optional(),
    dueTo: civilDateSchema.optional(),
    amountFromCents: z.number().int().nonnegative().optional(),
    amountToCents: z.number().int().nonnegative().optional(),
  })
  .strict()
  .refine((value) => !value.dueFrom || !value.dueTo || value.dueFrom <= value.dueTo, {
    path: ["dueTo"],
    message: "O fim deve ser igual ou posterior ao início.",
  })
  .refine(
    (value) =>
      value.amountFromCents === undefined ||
      value.amountToCents === undefined ||
      value.amountFromCents <= value.amountToCents,
    { path: ["amountToCents"], message: "O máximo deve ser igual ou maior que o mínimo." },
  )
  .refine(
    (value) =>
      value.studentFilter === undefined ||
      (value.studentId !== undefined && value.view === "all" && value.statuses === undefined),
    {
      path: ["studentFilter"],
      message: "O filtro automático exige um aluno e a visão de parcelas sem outros status.",
    },
  );

export const financeStudentSummaryInputSchema = z.object({ studentId: z.string().uuid() }).strict();

/**
 * CONTRACT: agreed with the contract. LINKED: posted on its own in a contract; tuition posted this
 * way keeps the contract's punctuality discount and interest. STANDALONE: without a contract.
 */
export const chargeSourceSchema = z.enum(["CONTRACT", "LINKED", "STANDALONE"]);
export type ChargeSource = z.infer<typeof chargeSourceSchema>;

export const financeInstallmentRowSchema = z
  .object({
    installmentId: z.string().uuid(),
    orderId: z.string().uuid(),
    origin: orderKindSchema,
    material: z
      .object({
        name: z.string(),
        payment: z.enum(["CASH", "INSTALLMENTS"]),
        installmentCount: z.number().int().positive(),
      })
      .strict()
      .optional(),
    sequenceNumber: z.number().int().positive(),
    scheduleTotal: z.number().int().nonnegative(),
    payer: z.object({ id: z.string().uuid(), name: z.string() }).strict(),
    beneficiaries: z.array(
      z
        .object({
          studentId: z.string().uuid(),
          fullName: z.string(),
          namesake: namesakeSchema.optional(),
        })
        .strict(),
    ),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    paidOn: civilDateSchema.nullable().optional(),
    paymentMethodNames: z.array(z.string()).optional(),
    /** Only on paid installments: whether any of their receipts has a proof attached. */
    hasProof: z.boolean().optional(),
    originalAmountCents: z.number().int(),
    expectedAmountCents: z.number().int(),
    paidAmountCents: z.number().int(),
    collectibleBalanceCents: z.number().int().nonnegative(),
    /** Only on what a screen shows as overdue: with late fee and interest, as the student page. */
    owedTodayCents: z.number().int().nonnegative().optional(),
    onTimeAmountCents: z.number().int().nonnegative().nullable(),
    /** The name of the charge. The API always fills it when `origin` is OTHER. */
    description: z.string().nullable().optional(),
    chargeSource: chargeSourceSchema.optional(),
    status: financeInstallmentStatusSchema,
    /** The settlement of an ended contract, or an installment that this settlement replaced. */
    terminationRole: z.enum(["SETTLEMENT", "REPLACED"]).optional(),
    overdueDays: z.number().int().nonnegative(),
    suspendedUntil: civilDateSchema.nullable().optional(),
  })
  .strict();

export const financeInstallmentCountsSchema = z
  .object({
    all: z.number().int().nonnegative(),
    paid: z.number().int().nonnegative(),
    overdue: z.number().int().nonnegative(),
  })
  .strict();

const financeOverdueInstallmentRowSchema = financeInstallmentRowSchema.extend({
  collectibleBalanceCents: z.number().int().positive(),
  status: z.literal("OVERDUE"),
  overdueDays: z.number().int().positive(),
});

export const financeOverduePayerGroupSchema = z
  .object({
    payer: financeInstallmentRowSchema.shape.payer,
    installmentCount: z.number().int().positive(),
    collectibleBalanceCents: z.number().int().positive(),
    owedTodayCents: z.number().int().nonnegative().optional(),
    maxOverdueDays: z.number().int().positive(),
    beneficiaries: financeInstallmentRowSchema.shape.beneficiaries,
    rows: z.array(financeOverdueInstallmentRowSchema),
  })
  .strict();
export type FinanceOverduePayerGroup = z.infer<typeof financeOverduePayerGroupSchema>;

export const financePayerGroupSchema = z
  .object({
    payer: financeInstallmentRowSchema.shape.payer,
    installmentCount: z.number().int().positive(),
    collectibleBalanceCents: z.number().int().nonnegative(),
    owedTodayCents: z.number().int().nonnegative().optional(),
    paidAmountCents: z.number().int().nonnegative(),
    maxOverdueDays: z.number().int().nonnegative(),
    beneficiaries: financeInstallmentRowSchema.shape.beneficiaries,
    rows: z.array(financeInstallmentRowSchema).min(1),
  })
  .strict();
export type FinancePayerGroup = z.infer<typeof financePayerGroupSchema>;

const financeInstallmentsOutputFields = {
  ...paginationResultFields(financeInstallmentsPaginationPolicy),
  counts: financeInstallmentCountsSchema,
};

export const financeInstallmentsOutputSchema = z.discriminatedUnion("view", [
  z
    .object({
      view: z.literal("all"),
      ...financeInstallmentsOutputFields,
      rows: z.array(financeInstallmentRowSchema),
      studentFilter: z.enum(["all", "overdue", "paid"]).optional(),
    })
    .strict(),
  z
    .object({
      view: z.literal("paid"),
      ...financeInstallmentsOutputFields,
      rows: z.array(financeInstallmentRowSchema),
    })
    .strict(),
  z
    .object({
      ...financeInstallmentsOutputFields,
      view: z.literal("overdue"),
      groups: z.array(financeOverduePayerGroupSchema),
      pageSize: z.literal(FINANCE_OVERDUE_PAYERS_PAGE_SIZE),
    })
    .strict(),
  z
    .object({
      ...financeInstallmentsOutputFields,
      view: z.literal("grouped"),
      groups: z.array(financePayerGroupSchema),
      pageSize: z.literal(FINANCE_OVERDUE_PAYERS_PAGE_SIZE),
    })
    .strict(),
]);

export type FinanceInstallmentsInput = z.infer<typeof financeInstallmentsInputSchema>;
export type FinanceInstallmentsOutput = z.infer<typeof financeInstallmentsOutputSchema>;
export type FinanceInstallmentRow = z.infer<typeof financeInstallmentRowSchema>;

export const dueDaySchema = z.union([
  z.literal(FINANCE_DUE_DAY_FIFTH),
  z.literal(FINANCE_DUE_DAY_TENTH),
  z.literal(FINANCE_DUE_DAY_FIFTEENTH),
  z.literal(FINANCE_DUE_DAY_TWENTIETH),
  z.literal(FINANCE_DUE_DAY_TWENTY_FIFTH),
]);

const PAYER_ADDITIONAL_RG_MESSAGE = "Informe o RG no lugar do CPF quando o pagador não tiver CPF.";

const payerCreateFields = {
  name: requiredText,
  documentType: documentTypeSchema.nullish(),
  documentNumber: z.string().trim().min(1, "Informe o número do documento.").nullish(),
  /** RG kept beside a CPF; a payer with only RG keeps it in the document pair. */
  additionalRg: optionalText,
  phone: optionalText,
  email: optionalText,
};

export const payerCreateInputSchema = z
  .object(payerCreateFields)
  .strict()
  .refine((payer) => Boolean(payer.documentNumber?.trim()), {
    path: ["documentNumber"],
    message: "Informe o CPF ou RG do pagador.",
  })
  .refine((payer) => Boolean(payer.phone?.trim() || payer.email?.trim()), {
    path: ["phone"],
    message: "Informe pelo menos um contato: telefone ou e-mail.",
  })
  .refine((payer) => !payer.documentNumber || Boolean(payer.documentType), {
    path: ["documentType"],
    message: DOCUMENT_NUMBER_REQUIRES_TYPE_MESSAGE,
  })
  .refine((payer) => !payer.additionalRg || payer.documentType === "CPF", {
    path: ["additionalRg"],
    message: PAYER_ADDITIONAL_RG_MESSAGE,
  });

const existingPayerInputSchema = z
  .object({
    mode: z.literal("existing"),
    payerId: z.string().uuid(INVALID_PAYER_ID_MESSAGE),
  })
  .strict();

const createPayerInputSchema = z
  .object({
    mode: z.literal("create"),
    ...payerCreateFields,
  })
  .strict();

export const financePayerInputSchema = z
  .discriminatedUnion("mode", [existingPayerInputSchema, createPayerInputSchema])
  .superRefine((payer, context) => {
    if (payer.mode !== "create") return;
    const { mode: _mode, ...details } = payer;
    const parsed = payerCreateInputSchema.safeParse(details);
    if (!parsed.success) for (const issue of parsed.error.issues) context.addIssue(issue);
  });

const MAX_CHARGE_DESCRIPTION_LENGTH = 120;
const NULL_CHARACTER = "\u0000";
/** Spaces, controls, marks without a glyph and the blank braille pattern. */
const INVISIBLE_TEXT = /^[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]*$/u;

const withPlainLineBreaks = (text: string): string => text.replaceAll(/\r\n?/gu, "\n");
const inOneLine = (text: string): string => text.replaceAll(/\s*[\n\r\u2028\u2029]+\s*/gu, " ");

/** PostgreSQL cannot store a null character, and a text nobody can see says nothing. */
function visibleText(
  message: string,
  clean: (text: string) => string,
): z.ZodEffects<z.ZodEffects<z.ZodEffects<z.ZodString>>> {
  return z
    .string()
    .refine((text) => !text.includes(NULL_CHARACTER), "O texto tem um caractere inválido.")
    .refine((text) => !INVISIBLE_TEXT.test(text), message)
    .transform(clean);
}

/** The name of a charge is one line. */
const chargeDescriptionSchema = visibleText("Informe a descrição da cobrança.", inOneLine).pipe(
  z
    .string()
    .trim()
    .max(
      MAX_CHARGE_DESCRIPTION_LENGTH,
      `Use até ${MAX_CHARGE_DESCRIPTION_LENGTH} caracteres na descrição.`,
    ),
);

/** Chosen by the client once per intention, so sending it again never creates a second record. */
const commandIdSchema = z
  .string({ required_error: "Informe o identificador da operação." })
  .uuid("Identificador da operação inválido.");

const orderCommercialFieldsSchema = z.object({
  kind: orderKindSchema,
  beneficiaryStudentIds: z
    .array(z.string().uuid("Identificador de aluno invalido."))
    .length(1, "Informe exatamente um beneficiário."),
  principalAmountCents: z
    .number()
    .int("Valor principal deve ser inteiro.")
    .positive("Valor principal deve ser maior que zero.")
    .max(MAX_PERSISTED_AMOUNT_CENTS, "O valor ultrapassa o limite permitido."),
  installmentCount: z
    .number()
    .int("Quantidade de parcelas deve ser inteira.")
    .min(1, "Informe ao menos uma parcela.")
    .default(1),
  /** First due date, on any day, past or future; the next installments follow it monthly. */
  firstDueDate: civilDateSchema.optional(),
  /** Older form: the first installment falls on the next `dueDay` after `startDate`. */
  startDate: dateOnlyInputSchema.optional(),
  dueDay: dueDaySchema.optional(),
  signedOrderArtifactId: z.string().uuid("Identificador de artefato invalido.").optional(),
});

function checkOrderSchedule(
  input: Pick<
    z.infer<typeof orderCommercialFieldsSchema>,
    "principalAmountCents" | "installmentCount" | "firstDueDate" | "startDate" | "dueDay"
  >,
  context: z.RefinementCtx,
): void {
  const derived = input.startDate !== undefined && input.dueDay !== undefined;
  const partial = input.startDate !== undefined || input.dueDay !== undefined;
  if (input.firstDueDate === undefined ? !derived : partial)
    context.addIssue({
      code: "custom",
      path: ["firstDueDate"],
      message: "Informe o primeiro vencimento.",
    });
  if (input.principalAmountCents < input.installmentCount)
    context.addIssue({
      code: "custom",
      path: ["installmentCount"],
      message: "Cada parcela deve ter pelo menos um centavo.",
    });
}

/**
 * Input for `finance.createOrder` (S-FIN-1): one charge of any kind, on its own or linked to a
 * current or finished contract. A linked charge is owed by the contract's payer, so it takes
 * `contractId` in place of `payer`. Existence checks are enforced in the service layer.
 */
export const financeCreateOrderInputSchema = orderCommercialFieldsSchema
  .extend({
    /** Makes a retry return the first charge. */
    commandId: commandIdSchema,
    contractId: z.string().uuid("Identificador de contrato invalido.").optional(),
    description: chargeDescriptionSchema.optional(),
    payer: financePayerInputSchema.optional(),
  })
  .strict()
  .superRefine(checkOrderSchedule)
  .superRefine((input, context) => {
    if ((input.contractId === undefined) === (input.payer === undefined))
      context.addIssue({
        code: "custom",
        path: ["payer"],
        message: input.contractId
          ? "O pagador desta cobrança é o do contrato."
          : "Informe o pagador ou escolha um contrato.",
      });
    if (input.contractId && input.kind === "MATERIAL")
      context.addIssue({
        code: "custom",
        path: ["kind"],
        message: "Use a venda de livro para cobrar material neste contrato.",
      });
  });

/**
 * Input for `finance.updateOrder`: corrects a charge posted by `finance.createOrder`, with or
 * without a contract. Payer changes are out of scope, and an active payment is reversed first.
 */
export const financeUpdateOrderInputSchema = orderCommercialFieldsSchema
  .extend({
    orderId: z.string().uuid(INVALID_ORDER_ID_MESSAGE),
    /** Left out, the description stays; null clears it. */
    description: chargeDescriptionSchema.nullish(),
    /** The terms the form was opened with, as listed; a charge changed since then is refused. */
    seen: z
      .object({
        kind: orderKindSchema,
        /** Null only for an old charge that names no student. */
        beneficiaryStudentId: z.string().uuid("Identificador de aluno invalido.").nullable(),
        principalAmountCents: z.number().int().nonnegative(),
        installmentCount: z.number().int().nonnegative(),
        firstDueDate: civilDateSchema,
        description: z.string().nullable(),
      })
      .strict(),
  })
  .strict()
  .superRefine(checkOrderSchedule);

export const financeRegisterPaymentInputSchema = z
  .object({
    /** Makes a retry return the first receipt. */
    commandId: commandIdSchema,
    payerId: z.string().uuid(INVALID_PAYER_ID_MESSAGE),
    date: dateOnlyInputSchema,
    amountCents: z
      .number()
      .int("Valor do pagamento deve ser inteiro.")
      .nonnegative("Valor do pagamento nao pode ser negativo."),
    method: paymentMethodSchema,
    note: optionalText,
    externalReference: optionalText,
    allocations: z
      .array(
        z
          .object({
            installmentId: z.string().uuid(INVALID_INSTALLMENT_ID_MESSAGE),
            amountCents: z
              .number()
              .int("Valor da alocacao deve ser inteiro.")
              .nonnegative("Valor da alocacao nao pode ser negativo."),
          })
          .strict(),
      )
      .min(1, "Informe ao menos uma alocacao."),
  })
  .strict();

export const financePaymentReversalKindSchema = z.enum(["CANCELLATION", "REFUND"]);
const MAX_REVERSAL_REASON_LENGTH = 500;
const MAX_REFUND_REFERENCE_LENGTH = 120;

export const financeReversePaymentInputSchema = z
  .object({
    commandId: z.string().uuid(),
    /** On whose finance page it was done, when the payment is of more than one student. */
    studentId: z.string().uuid().optional(),
    paymentEntryId: z.string().uuid(),
    kind: financePaymentReversalKindSchema,
    occurredOn: dateOnlyInputSchema.optional(),
    reason: z.string().trim().max(MAX_REVERSAL_REASON_LENGTH).nullish(),
    refundMethod: paymentMethodSchema.nullish(),
    refundReference: z.string().trim().max(MAX_REFUND_REFERENCE_LENGTH).nullish(),
    /**
     * What the receipt still had when the form was opened; another return makes it stale. Optional
     * only so that a page from before this field can recover what it sent: a new return needs it.
     */
    seenAvailableCents: z.number().int().nonnegative().optional(),
    /** False forgives what a cancelled receipt would leave owed in an ended contract. */
    chargeAgain: z.boolean().optional(),
    allocations: z.array(
      z
        .object({
          paymentAllocationId: z.string().uuid(),
          amountCents: z.number().int().positive(),
        })
        .strict(),
    ),
  })
  .strict()
  .superRefine((value, context) => {
    const amount = value.allocations.reduce((total, row) => total + row.amountCents, 0);
    if (amount <= 0)
      context.addIssue({
        code: "custom",
        path: ["allocations"],
        message: "Informe um valor para cancelar ou devolver.",
      });
    if (
      new Set(value.allocations.map((row) => row.paymentAllocationId)).size !==
      value.allocations.length
    )
      context.addIssue({
        code: "custom",
        path: ["allocations"],
        message: "Parcela repetida na operação.",
      });
    if (value.kind === "REFUND" && !value.refundMethod)
      context.addIssue({
        code: "custom",
        path: ["refundMethod"],
        message: "Informe a forma da devolução.",
      });
  });

export const financeBatchReconcileInputSchema = z
  .object({
    /** Makes a retry return the first receipts. */
    commandId: commandIdSchema,
    date: dateOnlyInputSchema,
    method: paymentMethodSchema,
    externalReference: optionalText,
    installmentIds: z
      .array(z.string().uuid(INVALID_INSTALLMENT_ID_MESSAGE))
      .min(1, "Informe ao menos uma parcela."),
  })
  .strict();

export const payerCreateProcedureInputSchema = payerCreateInputSchema;

export const installmentAdjustmentTypeSchema = z.enum([
  "INTEREST",
  "LATE_FEE",
  "DISCOUNT",
  "CORRECTION",
]);

const MIN_CANCELLATION_REASON_LENGTH = 3;
const MAX_CANCELLATION_REASON_LENGTH = 2000;
const REMOVAL_REASON_MESSAGE = "Informe o motivo da remoção.";
function cancellationReason(message: string): z.ZodType<string, z.ZodTypeDef, string> {
  return visibleText(message, withPlainLineBreaks).pipe(
    z
      .string()
      .trim()
      .min(MIN_CANCELLATION_REASON_LENGTH, message)
      .max(
        MAX_CANCELLATION_REASON_LENGTH,
        `O motivo deve ter no máximo ${MAX_CANCELLATION_REASON_LENGTH} caracteres.`,
      ),
  );
}

/** Input for `finance.cancelMaterialOrder`; `commandId` makes retries idempotent. */
export const financeCancelMaterialOrderInputSchema = z
  .object({
    orderId: z.string().uuid(),
    reason: cancellationReason("Informe o motivo do cancelamento."),
    commandId: z.string().uuid(),
  })
  .strict();

/** Input for `finance.cancelCharge`: removes a charge posted by `finance.createOrder`. */
export const financeCancelChargeInputSchema = financeCancelMaterialOrderInputSchema;
export type FinanceCancelChargeInput = z.infer<typeof financeCancelChargeInputSchema>;

export type FinanceCancelMaterialOrderInput = z.infer<typeof financeCancelMaterialOrderInputSchema>;

/** Input for `finance.removePlannedBook`: a book promised in the contract that was never charged. */
export const financeRemovePlannedBookInputSchema = z
  .object({
    contractId: z.string().uuid(),
    semester: z.number().int().positive(),
    reason: cancellationReason(REMOVAL_REASON_MESSAGE),
    commandId: z.string().uuid(),
  })
  .strict();

export type FinanceRemovePlannedBookInput = z.infer<typeof financeRemovePlannedBookInputSchema>;

const contractFeeSchema = z
  .object({
    amountCents: z
      .number()
      .int()
      .positive("Informe um valor maior que zero.")
      .max(MAX_PERSISTED_AMOUNT_CENTS, "O valor ultrapassa o limite permitido."),
    dueDate: civilDateSchema,
  })
  .strict()
  .nullable();

/**
 * Input for `finance.setContractEnrollmentFee`: the fee the contract should have. Null removes it.
 */
export const contractEnrollmentFeeInputSchema = z
  .object({
    /** One per intention: adding the fee again after a removal takes a new one. */
    commandId: commandIdSchema,
    contractId: z.string().uuid(),
    fee: contractFeeSchema,
    /** The fee the form was opened with, null when there was none; a newer one is refused. */
    seen: contractFeeSchema,
    reason: cancellationReason(REMOVAL_REASON_MESSAGE).optional(),
  })
  .strict()
  .refine(
    (input) => input.fee !== null || (input.reason?.length ?? 0) >= MIN_CANCELLATION_REASON_LENGTH,
    { path: ["reason"], message: REMOVAL_REASON_MESSAGE },
  );

export type ContractEnrollmentFeeInput = z.infer<typeof contractEnrollmentFeeInputSchema>;

/**
 * Input for `finance.waiveInstallment` (S-FIN-5).
 */
export const financeWaiveInstallmentInputSchema = z
  .object({
    installmentId: z.string().uuid(INVALID_INSTALLMENT_ID_MESSAGE),
    reason: requiredText,
  })
  .strict();

/**
 * Input for `finance.addInstallmentAdjustment` (S-FIN-8 and charged interest/multa).
 */
export const financeAddInstallmentAdjustmentInputSchema = z
  .object({
    installmentId: z.string().uuid(INVALID_INSTALLMENT_ID_MESSAGE),
    type: installmentAdjustmentTypeSchema,
    amountCents: z.number().int("Valor do ajuste deve ser inteiro."),
    reason: optionalText,
  })
  .strict();

const MIN_REPORT_YEAR = 2000;
const MAX_REPORT_YEAR = 2100;
export const contractClosingsInputSchema = z
  .object({ year: z.number().int().min(MIN_REPORT_YEAR).max(MAX_REPORT_YEAR) })
  .strict();

export const MAX_MONTH_SPAN = 36;
const MONTHS_IN_YEAR = 12;
const MONTH = /^20\d{2}-(0[1-9]|1[0-2])$/u;

function monthIndex(month: string): number {
  const [year, number] = month.split("-").map(Number) as [number, number];
  return year * MONTHS_IN_YEAR + number;
}

export const monthRange = z
  .object({
    from: z.string().regex(MONTH, "use AAAA-MM"),
    to: z.string().regex(MONTH, "use AAAA-MM"),
  })
  .strict()
  .refine(({ from, to }) => from <= to, "o período começa depois de terminar")
  .refine(
    ({ from, to }) => monthIndex(to) - monthIndex(from) < MAX_MONTH_SPAN,
    `o período pode ter no máximo ${MAX_MONTH_SPAN} meses`,
  );
