import { addCalendarMonths, nearestContractUnits, shortenedDueDay } from "@lazuli/domain";
import { z } from "zod";

import { civilDateSchema } from "./civil-date.js";
import { financePayerInputSchema, payerCreateInputSchema, paymentMethodSchema } from "./finance.js";
import { studentCreateInputSchema } from "./student.js";

const MAX_PERCENT = 100;
const PERCENT_DECIMAL_PLACES = 4;
const MAX_DURATION_MONTHS = 120;
const MAX_PLANNED_BOOKS = 120;
const MAX_MONTHLY_AMOUNT_CENTS = 1_000_000_000;
const MAX_PERSISTED_AMOUNT_CENTS = 2_147_483_647;
const LAST_MONTH_DAY = 31;
const MAX_SEARCH_LENGTH = 80;
const MAX_AGREEMENT_LENGTH = 5000;

const percentage = z
  .number()
  .finite()
  .min(0)
  .max(MAX_PERCENT)
  .refine((value) => Number(value.toFixed(PERCENT_DECIMAL_PLACES)) === value);

const scholarshipPercentage = z
  .number({ invalid_type_error: "Informe um percentual válido para a bolsa." })
  .min(0, "O percentual da bolsa deve ser entre 0 e 100.")
  .max(MAX_PERCENT, "O percentual da bolsa deve ser entre 0 e 100.")
  .refine((value) => Number(value.toFixed(PERCENT_DECIMAL_PLACES)) === value, {
    message: "Use até quatro casas decimais no percentual da bolsa.",
  });

const newContractPayerSchema = payerCreateInputSchema;

export const contractMaterialInputSchema = z
  .object({
    receivedMethod: paymentMethodSchema.optional(),
    firstDueDate: civilDateSchema.optional(),
    schedule: z
      .array(
        z
          .object({
            /** Only an intention; left out, the method is chosen when the payment is registered. */
            method: paymentMethodSchema.optional(),
            dueDate: civilDateSchema.optional(),
            externalInstallments: z.number().int().min(1).max(MAX_DURATION_MONTHS),
            amountCents: z.number().int().positive().max(MAX_PERSISTED_AMOUNT_CENTS).optional(),
            cardFeePct: percentage.refine((value) => value < MAX_PERCENT).optional(),
          })
          .strict()
          .refine(
            (line) =>
              line.method !== undefined ||
              (line.externalInstallments === 1 && line.cardFeePct === undefined),
            {
              path: ["method"],
              message: "Escolha a forma de pagamento para parcelar no cartão ou aplicar taxa.",
            },
          ),
      )
      .min(1)
      .max(MAX_DURATION_MONTHS)
      .optional(),
    stageIds: z.array(z.string().uuid()).min(1, "Selecione pelo menos um livro."),
    category: z.enum(["CHILD", "ADULT"]),
    scholarshipPct: scholarshipPercentage.optional(),
    scholarshipAgreement: z
      .string()
      .trim()
      .max(MAX_AGREEMENT_LENGTH, "Use até 5.000 caracteres.")
      .nullish(),
    payment: z.enum(["INSTALLMENTS", "CASH"]),
    installmentCount: z
      .number()
      .int("Informe um número inteiro de parcelas.")
      .min(1, "Informe pelo menos uma parcela.")
      .max(MAX_PERSISTED_AMOUNT_CENTS),
    quoteVersion: z.union([z.string().regex(/^[a-f0-9]{64}$/u), z.literal("AGREED_PRICE")]),
    expectedTotalCents: z.number().int().nonnegative().max(MAX_PERSISTED_AMOUNT_CENTS),
    priceOverrideCents: z
      .number()
      .int()
      .min(1, "Informe um valor maior que zero.")
      .max(MAX_PERSISTED_AMOUNT_CENTS)
      .optional(),
    cardFeeOverridePct: z
      .number({ invalid_type_error: "Informe uma taxa válida para o cartão." })
      .finite()
      .min(0, "A taxa não pode ser negativa.")
      .lt(MAX_PERCENT, "A taxa deve ser menor que 100%.")
      .refine((value) => Number(value.toFixed(PERCENT_DECIMAL_PLACES)) === value, {
        message: "Use até quatro casas decimais na taxa.",
      })
      .optional(),
  })
  .strict()
  .refine((value) => new Set(value.stageIds).size === value.stageIds.length, {
    path: ["stageIds"],
    message: "Selecione livros de estágios diferentes.",
  })
  .refine(
    (input) =>
      input.payment === "CASH" || input.scholarshipPct === MAX_PERCENT
        ? input.installmentCount === 1
        : true,
    {
      path: ["installmentCount"],
      message: "O pagamento à vista ou sem cobrança deve ser registrado em uma vez.",
    },
  )
  .refine(
    (input) =>
      input.cardFeeOverridePct === undefined ||
      (input.payment === "INSTALLMENTS" && input.scholarshipPct !== MAX_PERCENT),
    {
      path: ["cardFeeOverridePct"],
      message: "A taxa personalizada só se aplica a compras no cartão sem bolsa integral.",
    },
  )
  .superRefine((input, context) => {
    for (const issue of [...scheduleIssues(input), ...scholarshipIssues(input)])
      context.addIssue({ code: "custom", ...issue });
  });

type MaterialIssue = { path: string[]; message: string };
type MaterialTerms = {
  payment: "INSTALLMENTS" | "CASH";
  installmentCount: number;
  receivedMethod?: string | null | undefined;
  schedule?: { amountCents?: number | undefined }[] | undefined;
  scholarshipPct?: number | null | undefined;
  scholarshipAgreement?: string | null | undefined;
};

function scheduleIssues(input: MaterialTerms): MaterialIssue[] {
  if (!input.schedule) return [];
  const issues: MaterialIssue[] = [];
  const amounts = input.schedule.filter((line) => line.amountCents !== undefined).length;
  if (amounts > 0 && amounts !== input.schedule.length)
    issues.push({
      path: ["schedule"],
      message: "Informe o valor de todas as parcelas ou de nenhuma.",
    });
  // The schedule replaces the single purchase terms, so those must stay at their defaults.
  if (input.payment !== "CASH" || input.installmentCount !== 1 || input.receivedMethod)
    issues.push({
      path: ["schedule"],
      message: "Informe os termos de pagamento em cada parcela prevista.",
    });
  return issues;
}

function scholarshipIssues(input: MaterialTerms): MaterialIssue[] {
  const percent = input.scholarshipPct ?? 0;
  const reason = input.scholarshipAgreement?.trim();
  if (percent > 0 && !reason)
    return [{ path: ["scholarshipAgreement"], message: "Informe o motivo da bolsa do material." }];
  if (percent === 0 && reason)
    return [{ path: ["scholarshipPct"], message: "Informe o percentual da bolsa de material." }];
  return [];
}

export function materialDueDatesInPeriod(
  schedule: NonNullable<ContractMaterialInput["schedule"]>,
  /** Without term limits only the first date and the order are checked. */
  period: { firstDueDate: string; startsOn?: string | undefined; endsOn?: string | undefined },
): boolean {
  let previous = "";
  return schedule.every((row, index) => {
    const due = row.dueDate ?? addCalendarMonths(period.firstDueDate, index);
    const valid =
      (index !== 0 || due === period.firstDueDate) &&
      due >= previous &&
      (period.startsOn === undefined || due >= period.startsOn) &&
      (period.endsOn === undefined || due <= period.endsOn);
    previous = due;
    return valid;
  });
}

/**
 * Sells books. With `contractId` (current, future or finished) the contract supplies the student
 * and the payer; without one, `studentId` and `payer` are required. The price and the scholarship
 * of the book are its own: a tuition scholarship changes neither.
 */
export const addContractMaterialInputSchema = z
  .object({
    /** Makes a retry return the first sale. */
    commandId: z.string().uuid(),
    contractId: z.string().uuid().optional(),
    studentId: z.string().uuid().optional(),
    payer: financePayerInputSchema.optional(),
    /** The contract row this sale fills. */
    semester: z.number().int().positive().optional(),
    firstDueDate: civilDateSchema,
    material: contractMaterialInputSchema,
  })
  .strict()
  .superRefine((input, context) => {
    const loose = [input.studentId, input.payer].filter((value) => value !== undefined).length;
    if (input.contractId ? loose > 0 : loose < 2)
      context.addIssue({
        code: "custom",
        path: [input.contractId || input.payer ? "studentId" : "payer"],
        message: input.contractId
          ? "O aluno e o pagador desta venda são os do contrato."
          : "Informe o aluno e o pagador, ou escolha um contrato.",
      });
    if (!input.contractId && input.semester !== undefined)
      context.addIssue({
        code: "custom",
        path: ["semester"],
        message: "Só um contrato tem livros combinados por semestre.",
      });
  });

type ContractBooks = {
  books?: { acquisition?: ContractMaterialInput | undefined }[] | undefined;
  material?: ContractMaterialInput | undefined;
  firstDueDate: string;
};

function contractAcquisitions(input: ContractBooks): ContractMaterialInput[] {
  return (
    input.books?.flatMap((book) => (book.acquisition ? [book.acquisition] : [])) ??
    (input.material ? [input.material] : [])
  );
}

/** A book may fall due outside the term; only the order of its dates is an error. */
function acquisitionDatesInOrder(input: ContractBooks): boolean {
  return contractAcquisitions(input).every(
    (material) =>
      !material.schedule ||
      materialDueDatesInPeriod(material.schedule, {
        firstDueDate: material.firstDueDate ?? input.firstDueDate,
      }),
  );
}

/** Planned due dates of the books, for the warning about dates outside the term. */
export function contractBookDueDates(input: ContractBooks): string[] {
  return contractAcquisitions(input).flatMap((material) =>
    (material.schedule ?? []).map(
      (line, index) =>
        line.dueDate ?? addCalendarMonths(material.firstDueDate ?? input.firstDueDate, index),
    ),
  );
}

export type ContractMaterialInput = z.infer<typeof contractMaterialInputSchema>;
export type AddContractMaterialInput = z.infer<typeof addContractMaterialInputSchema>;

type PlannedBook = {
  stageId: string | null;
  acquisitionSemester: number | null;
  acquisition?: ContractMaterialInput | undefined;
};

function booksMatchContract(books: readonly PlannedBook[]): boolean {
  const stageIds = books.flatMap(({ stageId }) => (stageId ? [stageId] : []));
  return (
    new Set(stageIds).size === stageIds.length &&
    books.every((book) => bookMatchesAcquisition(book))
  );
}

function bookMatchesAcquisition(book: PlannedBook): boolean {
  const acquisition = book.acquisition;
  return (
    !acquisition ||
    (book.acquisitionSemester === null &&
      acquisition.stageIds.length === 1 &&
      acquisition.stageIds[0] === book.stageId)
  );
}

const contractMaterialIntentSchema = contractMaterialInputSchema.refine(
  (input) => !input.receivedMethod,
  {
    path: ["receivedMethod"],
    message: "Registre o pagamento no financeiro do aluno após criar o contrato.",
  },
);

export const createMonthlyContractInputSchema = z
  .object({
    commandId: z.string().uuid(),
    renewedFromId: z.string().uuid().optional(),
    material: contractMaterialIntentSchema.optional(),
    books: z
      .array(
        z
          .object({
            stageId: z.string().uuid().nullable(),
            agreedPriceCents: z.number().int().positive().max(MAX_PERSISTED_AMOUNT_CENTS).nullish(),
            /** Forecast kept by older contracts; a new book always brings its `acquisition`. */
            acquisitionSemester: z.number().int().positive().nullable(),
            acquisition: contractMaterialIntentSchema.optional(),
          })
          .strict(),
      )
      .max(MAX_PLANNED_BOOKS)
      .optional(),
    studentId: z.string().uuid().optional(),
    payerId: z.string().uuid().optional(),
    agreedOn: civilDateSchema,
    startsOn: civilDateSchema,
    endsOn: civilDateSchema.optional(),
    durationMonths: z.number().int().min(1).max(MAX_DURATION_MONTHS),
    installmentCount: z
      .number()
      .int()
      .positive()
      .max(MAX_DURATION_MONTHS, `Use até ${MAX_DURATION_MONTHS} parcelas.`)
      .optional(),
    firstDueDate: civilDateSchema,
    /** The agreed day, only when the month of the first due date is too short for it. */
    dueDay: z.number().int().min(1).max(LAST_MONTH_DAY).optional(),
    monthlyAmountCents: z.number().int().positive().max(MAX_MONTHLY_AMOUNT_CENTS),
    enrollmentFeeCents: z.number().int().nonnegative().max(MAX_PERSISTED_AMOUNT_CENTS).optional(),
    /** Left out, the fee is due on the agreement date. */
    enrollmentFeeDueDate: civilDateSchema.optional(),
    /**
     * Terms of this contract. Left out, they follow the renewed contract or the school; null
     * registers the contract without that term.
     */
    punctualityDiscountPct: percentage.nullish(),
    fixedLateFeeCents: z.number().int().nonnegative().max(MAX_PERSISTED_AMOUNT_CENTS).optional(),
    interestRatePctMonthly: percentage.nullish(),
    scholarshipPct: scholarshipPercentage.optional(),
    scholarshipAgreement: z
      .string()
      .trim()
      .max(MAX_AGREEMENT_LENGTH, "Use até 5.000 caracteres.")
      .nullish(),
    newPayer: newContractPayerSchema.optional(),
    newStudent: studentCreateInputSchema.optional(),
  })
  .strict()
  .superRefine((input, context) => {
    if ((input.scholarshipPct ?? 0) > 0 && !input.scholarshipAgreement?.trim()) {
      context.addIssue({
        code: "custom",
        path: ["scholarshipAgreement"],
        message: "Descreva o acordo da bolsa.",
      });
    }
    if (!(input.scholarshipPct ?? 0) && input.scholarshipAgreement?.trim()) {
      context.addIssue({
        code: "custom",
        path: ["scholarshipPct"],
        message: "Informe o percentual da bolsa.",
      });
    }
  })
  .superRefine((input, context) => {
    if (input.durationMonths * input.monthlyAmountCents > MAX_PERSISTED_AMOUNT_CENTS) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["monthlyAmountCents"],
        message: "O total do contrato ultrapassa o limite permitido.",
      });
    }
  })
  .superRefine((input, context) => {
    const end = input.endsOn ?? addCalendarMonths(input.startsOn, input.durationMonths);
    if (nearestContractUnits({ start: input.startsOn, end }) !== input.durationMonths) {
      context.addIssue({
        code: "custom",
        path: ["durationMonths"],
        message: "Confira a vigência do contrato.",
      });
    }
  })
  .superRefine(({ dueDay, firstDueDate }, context) => {
    if (dueDay !== undefined && shortenedDueDay(firstDueDate, dueDay) === undefined)
      context.addIssue({
        code: "custom",
        path: ["firstDueDate"],
        message: "O dia combinado não corresponde ao primeiro vencimento.",
      });
  })
  .superRefine((input, context) => {
    if (!acquisitionDatesInOrder(input))
      context.addIssue({
        code: "custom",
        path: ["books"],
        message: "Confira a ordem dos vencimentos do livro.",
      });
  })
  .superRefine((input, context) => {
    if (input.books && (input.material || !booksMatchContract(input.books))) {
      context.addIssue({
        code: "custom",
        path: ["books"],
        message: "Confira os livros: cada um entra uma vez, com a própria cobrança.",
      });
    }
    if (input.books?.some((book) => !book.acquisition)) {
      context.addIssue({
        code: "custom",
        path: ["books"],
        message:
          "Todo livro do contrato gera uma cobrança. Escolha o livro e confira os termos, ou remova-o.",
      });
    }
  })
  .superRefine((input, context) => {
    if ((input.studentId === undefined) === (input.newStudent === undefined)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["studentId"],
        message: "Selecione um aluno existente ou cadastre um novo.",
      });
    }
    if ((input.payerId === undefined) === (input.newPayer === undefined)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["payerId"],
        message: "Selecione um pagador existente ou cadastre um novo.",
      });
    }
  });

export const listContractsInputSchema = z
  .object({
    page: z.number().int().positive().default(1),
    query: z.string().trim().max(MAX_SEARCH_LENGTH).default(""),
    payerId: z.string().uuid().optional(),
    studentId: z.string().uuid().optional(),
    scheduleType: z.enum(["REGULAR", "PERSONALIZED", "VIP"]).optional(),
    materialState: z.enum(["ACQUIRED", "PLANNED"]).optional(),
    startsFrom: civilDateSchema.optional(),
    endsTo: civilDateSchema.optional(),
    status: z.enum(["INADIMPLENTE", "EM_DIA", "QUITADO", "SEM_SALDO", "CANCELADO"]).optional(),
  })
  .strict();

/** By enrollment, with its contract or still without one, whole students at a time. */
export const listEnrollmentsInputSchema = listContractsInputSchema.extend({
  followUp: z.boolean().optional(),
  materialState: z.enum(["ACQUIRED", "PLANNED", "TO_SET"]).optional(),
  missing: z.enum(["CONTRACT", "CLASS", "RENEWAL"]).optional(),
});

export const contractPartySearchInputSchema = z
  .object({
    query: z.string().trim().max(MAX_SEARCH_LENGTH),
  })
  .strict();

export type CreateMonthlyContractInput = z.infer<typeof createMonthlyContractInputSchema>;
