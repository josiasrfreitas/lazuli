import { z } from "zod";
import { civilDateSchema } from "./civil-date.js";

const MAX_FIELD_LENGTH = 512;
const MAX_OBSERVATIONS_LENGTH = 4000;
const field = z
  .string()
  .max(MAX_FIELD_LENGTH)
  .regex(/^[^\p{Cc}]*$/u);
const supplements = z
  .object({
    name: field,
    phone: field,
    email: field,
    address: field,
    cityState: field,
    cpf: field,
    birthDate: field,
    rg: field,
  })
  .partial()
  .strict();
const observations = z
  .string()
  .max(MAX_OBSERVATIONS_LENGTH)
  .refine((value) => !/\p{Cc}/u.test(value.replaceAll(/[\r\n\t]/gu, "")));

export const requestContractPreviewPdfSchema = z
  .object({
    contractId: z.string().uuid(),
    previewFingerprint: z.string().regex(/^[a-f0-9]{64}$/u),
    studentId: z.string().uuid(),
    signer: z.enum(["student", "guardian", "other"]),
    studentValues: supplements,
    partyValues: supplements,
    waived: z.boolean(),
    observations,
    includeImageClause: z.boolean(),
  })
  .strict();

const required = z.string().refine((text) => text.trim().length > 0);
const person = z
  .object({
    name: required,
    phone: required,
    email: required,
    address: required,
    cityState: required,
    cpf: required.nullable(),
    rg: required.nullish().default(null),
    birthDate: civilDateSchema,
  })
  .refine(({ cpf, rg }) => Boolean(cpf || rg), "Informe o CPF ou RG.");
const cents = z.number().int().nonnegative().safe();
const books = z.array(required).min(1);
export const contractPreviewSnapshotSchema = z
  .object({
    student: person,
    contractingParty: person,
    classLabel: required,
    stages: z.array(required),
    enrollmentFeeCents: cents,
    tuitionInstallmentsCents: z.array(cents),
    tuitionSchedule: z
      .array(z.object({ dueDate: civilDateSchema, cents }))
      .min(1)
      .optional(),
    firstTuitionDueDate: civilDateSchema.nullable(),
    nominalMonthlyCents: cents,
    onTimeMonthlyCents: cents,
    fixedDiscountCents: cents.optional(),
    fixedDiscountVaries: z.boolean().optional(),
    fullScholarship: z.object({ monthlyCents: cents.nullable() }).optional(),
    materialInstallmentsCents: z.array(cents),
    materialSales: z
      .array(
        z.object({
          books,
          payments: z.array(z.object({ dueDate: civilDateSchema.nullable(), cents })).min(1),
        }),
      )
      .optional(),
    withoutMaterial: z.boolean().optional(),
    materialOffers: z.array(
      z.object({
        books,
        dueDate: civilDateSchema,
        cashCents: cents,
        installmentAmountsCents: z.array(cents).min(1),
      }),
    ),
    priorMaterialPayments: z.array(z.object({ books, paidOn: civilDateSchema })),
    contractualObservations: observations,
    imageClause: z.enum(["included", "omitted"]),
    issuedOn: civilDateSchema,
  })
  .strict()
  .refine(
    (row) =>
      row.fullScholarship !== undefined ||
      (row.tuitionInstallmentsCents.length > 0 && row.firstTuitionDueDate !== null),
    "Informe as mensalidades do contrato.",
  );
