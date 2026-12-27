import { CONTINUITY_KINDS } from "@lazuli/domain";
import { z } from "zod";
import { civilDateSchema } from "./civil-date.js";
import { addContractMaterialInputSchema, createMonthlyContractInputSchema } from "./contracts.js";

const MAX_BOOKS = 20;
const MAX_REASON_LENGTH = 500;

export const continuityMoveSchema = z
  .object({
    /** The stage being left, as the screen showed it: it refuses a move decided on old data. */
    sourceProgressId: z.string().uuid(),
    kind: z.enum(CONTINUITY_KINDS),
    /** A class already open, or the plan the formation still has to open. */
    target: z.union([
      z.object({ classId: z.string().uuid() }).strict(),
      z.object({ planId: z.string().uuid() }).strict(),
    ]),
    effectiveDate: civilDateSchema,
  })
  .strict();

/** What one conversation settles for a student. It is saved whole or not at all. */
export const continuitySaveInputSchema = z
  .object({
    studentId: z.string().uuid(),
    move: continuityMoveSchema.optional(),
    contract: createMonthlyContractInputSchema.optional(),
    /** Books for a contract that already covers the class. */
    materials: z.array(addContractMaterialInputSchema).max(MAX_BOOKS).optional(),
  })
  .strict()
  .refine(
    (input) => Boolean(input.move ?? input.contract ?? input.materials?.length),
    "Escolha a turma, o material ou o contrato antes de salvar.",
  )
  .refine((input) => !input.contract || input.contract.studentId === input.studentId, {
    path: ["contract"],
    message: "O contrato deve ser do mesmo aluno.",
  })
  .refine((input) => !(input.contract && input.materials?.length), {
    path: ["materials"],
    message: "Os livros entram no contrato novo.",
  });

export const continuityUndoInputSchema = z
  .object({
    studentId: z.string().uuid(),
    /** The entry that the move recorded. */
    entryActionId: z.string().uuid(),
    reason: z.string().trim().max(MAX_REASON_LENGTH).optional(),
  })
  .strict();

export type ContinuitySaveInput = z.infer<typeof continuitySaveInputSchema>;
export type ContinuityMoveInput = z.infer<typeof continuityMoveSchema>;
