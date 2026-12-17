import { noteBodySchema } from "./notes.js";
import { z } from "zod";

export const DOCUMENT_NUMBER_REQUIRES_TYPE_MESSAGE =
  "Informe o tipo do documento quando preencher o numero.";
export const MINOR_REQUIRES_GUARDIAN_MESSAGE =
  "Responsavel obrigatorio para alunos menores de idade.";
export const MINOR_GUARDIAN_REQUIRES_CONTACT_MESSAGE =
  "Informe telefone ou email do responsavel para alunos menores de idade.";

const REQUIRED_TEXT_MESSAGE = "Campo obrigatorio.";
const INVALID_DATE_MESSAGE = "Data invalida.";
const SEARCH_QUERY_MAX_LENGTH = 80;

const requiredText = z.string().trim().min(1, REQUIRED_TEXT_MESSAGE);
const optionalText = z.string().trim().min(1, REQUIRED_TEXT_MESSAGE).nullish();

export const documentTypeSchema = z.enum(["CPF", "RG"]);
export const studentStatusSchema = z.enum([
  "INTAKE",
  "ACTIVE",
  "INACTIVE",
  "SUSPENDED",
  "COMPLETED",
  "DROPPED",
]);
export const STUDENT_STATUS_LABELS = {
  INTAKE: "Onboarding",
  ACTIVE: "Ativo",
  INACTIVE: "Inativo",
  SUSPENDED: "Trancado",
  COMPLETED: "Concluído",
  DROPPED: "Desistente",
} as const satisfies Record<z.infer<typeof studentStatusSchema>, string>;
export const dateOnlyInputSchema = z.coerce.date({
  errorMap: () => ({ message: INVALID_DATE_MESSAGE }),
});

export const addressInputSchema = z
  .object({
    street: optionalText,
    number: optionalText,
    complement: optionalText,
    neighborhood: optionalText,
    city: optionalText,
    state: optionalText,
    postalCode: optionalText,
  })
  .strict();

const personDocumentShape = {
  cpf: z
    .string()
    .trim()
    .refine(
      (value) => /^\d{11}$/u.test(value.replaceAll(/[.\s-]/gu, "")),
      "Informe os 11 dígitos do CPF.",
    )
    .nullish(),
  rg: z
    .string()
    .trim()
    .regex(/^(?=.*\d)[a-z0-9. -]+$/iu, "Informe um RG válido.")
    .nullish(),
  documentType: documentTypeSchema.nullish(),
  documentNumber: optionalText,
};

export const guardianCreateInputSchema = z
  .object({
    ...personDocumentShape,
    fullName: requiredText,
    relationship: optionalText,
    birthDate: dateOnlyInputSchema.nullish(),
    phone: optionalText,
    email: optionalText,
    address: addressInputSchema.nullish(),
  })
  .strict()
  .superRefine(validateDocumentPair)
  .superRefine(validateRequiredGuardian);

export const guardianUpdateInputSchema = z
  .object({
    ...personDocumentShape,
    fullName: requiredText.optional(),
    relationship: optionalText,
    birthDate: dateOnlyInputSchema.nullish(),
    phone: optionalText,
    email: optionalText,
    address: addressInputSchema.nullish(),
  })
  .strict()
  .superRefine(validateDocumentUpdate);

export const createGuardianReferenceSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("connect"), id: z.string().uuid() }).strict(),
  z
    .object({
      mode: z.literal("create"),
      input: guardianCreateInputSchema,
      useStudentAddress: z.boolean().optional(),
    })
    .strict(),
]);

export const updateGuardianReferenceSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("connect"), id: z.string().uuid() }).strict(),
  z.object({ mode: z.literal("disconnect") }).strict(),
  z
    .object({
      mode: z.literal("create"),
      input: guardianCreateInputSchema,
      useStudentAddress: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      mode: z.literal("update"),
      input: guardianUpdateInputSchema,
      useStudentAddress: z.boolean().optional(),
    })
    .strict(),
]);

export const studentCreateInputSchema = z
  .object({
    ...personDocumentShape,
    fullName: requiredText,
    phone: optionalText,
    email: optionalText,
    birthDate: dateOnlyInputSchema.nullish(),
    status: studentStatusSchema.optional(),
    notes: noteBodySchema.nullish(),
    address: addressInputSchema.nullish(),
    guardian: createGuardianReferenceSchema.optional(),
  })
  .strict()
  .superRefine(validateDocumentPair)
  .superRefine(validateRequiredStudent);

export const studentUpdateContactInputSchema = z
  .object({
    ...personDocumentShape,
    fullName: requiredText.optional(),
    phone: optionalText,
    email: optionalText,
    birthDate: dateOnlyInputSchema.nullish(),
    address: addressInputSchema.nullish(),
    guardian: updateGuardianReferenceSchema.optional(),
  })
  .strict()
  .superRefine(validateDocumentUpdate);
export const studentIdInputSchema = z.object({ id: z.string().uuid() }).strict();
export const studentUpdateContactProcedureInputSchema = z
  .object({
    id: studentIdInputSchema.shape.id,
    input: studentUpdateContactInputSchema,
  })
  .strict();

export const studentUpdateNotesInputSchema = z
  .object({
    id: z.string().uuid(),
    version: z.number().int().nonnegative().optional(),
    noteId: z.string().uuid().optional(),
    notes: noteBodySchema.nullish(),
  })
  .strict();

export const studentSearchInputSchema = z
  .object({ query: requiredText.max(SEARCH_QUERY_MAX_LENGTH) })
  .strict();

export const studentSetStatusInputSchema = z
  .object({ id: z.string().uuid(), status: studentStatusSchema })
  .strict();

function requireDocumentType(
  documentType: z.infer<typeof documentTypeSchema> | null | undefined,
  context: z.RefinementCtx,
): void {
  if (documentType === null || documentType === undefined) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: DOCUMENT_NUMBER_REQUIRES_TYPE_MESSAGE,
      path: ["documentType"],
    });
  }
}

type DocumentPairInput = {
  cpf?: string | null | undefined;
  rg?: string | null | undefined;
  documentNumber?: string | null | undefined;
  documentType?: z.infer<typeof documentTypeSchema> | null | undefined;
};

function validateDocumentPair(input: DocumentPairInput, context: z.RefinementCtx): void {
  if (
    (input.cpf !== undefined || input.rg !== undefined) &&
    (input.documentNumber !== undefined || input.documentType !== undefined)
  ) {
    context.addIssue({
      code: "custom",
      path: ["cpf"],
      message: "Use os campos separados de CPF e RG.",
    });
  }

  if (input.documentNumber !== null && input.documentNumber !== undefined) {
    requireDocumentType(input.documentType, context);
  }
}

function validateDocumentUpdate(input: DocumentPairInput, context: z.RefinementCtx): void {
  validateDocumentPair(input, context);
  if (input.cpf === null && input.rg === null)
    context.addIssue({ code: "custom", path: ["cpf"], message: "Informe o CPF ou RG." });
}

/** Required identity and a reachable contact for a complete student record. */
function validateRequiredStudent(
  input: DocumentPairInput & {
    birthDate?: Date | null | undefined;
    phone?: string | null | undefined;
    email?: string | null | undefined;
  },
  context: z.RefinementCtx,
): void {
  const missing = [
    [
      "cpf",
      !input.cpf && !input.rg && !input.documentNumber?.trim(),
      "Informe o CPF ou RG do aluno.",
    ],
    ["birthDate", !input.birthDate, "Informe o nascimento do aluno."],
    ["phone", !input.phone?.trim() && !input.email?.trim(), "Informe telefone ou e-mail do aluno."],
  ] as const;
  for (const [field, absent, message] of missing) {
    if (absent) context.addIssue({ code: z.ZodIssueCode.custom, path: [field], message });
  }
}

function validateRequiredGuardian(
  input: DocumentPairInput & {
    phone?: string | null | undefined;
    email?: string | null | undefined;
  },
  context: z.RefinementCtx,
): void {
  if (!input.cpf && !input.rg && !input.documentNumber?.trim())
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["cpf"],
      message: "Informe o CPF ou RG do responsável.",
    });
  if (!input.phone?.trim() && !input.email?.trim())
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["phone"],
      message: "Informe telefone ou e-mail do responsável.",
    });
}
