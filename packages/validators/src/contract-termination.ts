import { z } from "zod";
import { civilDateSchema } from "./civil-date.js";

export const MAX_TERMINATION_FEE_PERCENT = 300;
const FEE_DECIMAL_PLACES = 4;
const MAX_ENROLLMENTS = 20;
const MAX_INSTALLMENTS = 200;
const MIN_REASON_LENGTH = 5;
const MAX_REASON_LENGTH = 2000;

export const DEFAULT_TERMINATION_FEE_PCT = 20;
/** Why the contract ends: the student leaves for good, or stops for a while and may return. */
export const CONTRACT_TERMINATION_KINDS = ["WITHDRAWAL", "PAUSE"] as const;
export type ContractTerminationKind = (typeof CONTRACT_TERMINATION_KINDS)[number];
/** How a contract ended. Finishing the course is only recorded on the student's finance page. */
export type ContractEndingKind = ContractTerminationKind | "COMPLETION";
export const contractTerminationPreviewSchema = z
  .object({ contractId: z.string().uuid() })
  .strict();
export const contractTerminationConfirmSchema = z
  .object({
    contractId: z.string().uuid(),
    commandId: z.string().uuid(),
    version: z.string().min(1),
    /** Absent means WITHDRAWAL. */
    kind: z.enum(CONTRACT_TERMINATION_KINDS).optional(),
    /** Absent means today. */
    effectiveDate: civilDateSchema.optional(),
    /** Overdue installments cancelled without charge; the others enter the settlement. */
    waivedInstallmentIds: z.array(z.string().uuid()).max(MAX_INSTALLMENTS).optional(),
    /** The agreed fee in cents. It wins over `feePct`, kept for callers that send a percentage. */
    feeCents: z.number().int().nonnegative().optional(),
    feePct: z
      .number()
      .min(0)
      .max(MAX_TERMINATION_FEE_PERCENT, "A multa não pode passar de 300%.")
      .refine(
        (value) => Number(value.toFixed(FEE_DECIMAL_PLACES)) === value,
        "Use no máximo quatro casas decimais na multa.",
      )
      .optional(),
    retainedChargesCents: z.number().int().nonnegative(),
    dueDate: civilDateSchema,
    enrollmentIds: z.array(z.string().uuid()).max(MAX_ENROLLMENTS),
    reason: z
      .string()
      .trim()
      .min(MIN_REASON_LENGTH, "Explique o motivo em pelo menos 5 letras.")
      .max(MAX_REASON_LENGTH),
    acknowledged: z.literal(true),
  })
  .strict()
  .refine(({ feeCents, feePct }) => feeCents !== undefined || feePct !== undefined, {
    message: "Informe a multa. Use zero para não cobrar.",
    path: ["feeCents"],
  });
export const contractTerminationUndoSchema = z
  .object({
    contractId: z.string().uuid(),
    /** The ending that was reviewed, so a later one of the same contract is never undone for it. */
    terminationId: z.string().uuid(),
    reason: z.string().trim().max(MAX_REASON_LENGTH).optional(),
  })
  .strict();
export type ContractTerminationUndo = z.infer<typeof contractTerminationUndoSchema>;
export type ContractTerminationConfirm = z.infer<typeof contractTerminationConfirmSchema>;
