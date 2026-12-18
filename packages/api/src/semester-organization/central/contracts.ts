import { z, civilDateSchema, exitRiskReasonSchema } from "@lazuli/validators";
const MAX_PERCENT = 100;
const MAX_MINIMUM = 50;
const BATCH_LIMIT = 1000;
const EXIT_TEXT_LIMIT = 1200;
const INFORMANT_LIMIT = 240;
const id = z.string().uuid();
const mode = z.enum(["hold", "warn", "off"]);
const threshold = z.number().min(0).max(MAX_PERCENT);
export const criteria = z
  .object({
    grade: mode,
    attendance: mode,
    installment: mode,
    material: mode,
    gradeFloor: threshold,
    attendanceFloor: threshold,
  })
  .strict();
export const defaults = criteria.parse({
  grade: "hold",
  attendance: "hold",
  installment: "off",
  material: "off",
  gradeFloor: 60,
  attendanceFloor: 75,
});
export const scope = z.object({ semesterId: id });
export const settings = scope.extend({
  version: z.number().int().nonnegative(),
  previousMinimum: z.number().int(),
  minimum: z.number().int().min(1).max(MAX_MINIMUM),
  criteria,
});
const selection = z
  .array(z.object({ id, version: z.number().int().positive() }))
  .min(1)
  .max(BATCH_LIMIT)
  .refine(
    (items) => new Set(items.map((item) => item.id)).size === items.length,
    "Selecione cada proposta uma vez.",
  );
export const batch = scope.extend({ selection });
const exitFields = z.object({
  reasonCode: exitRiskReasonSchema.nullish(),
  reason: z.string().trim().max(EXIT_TEXT_LIMIT).nullish(),
  lastDay: civilDateSchema,
  informedBy: z.string().trim().max(INFORMANT_LIMIT).nullish(),
  pending: z.string().trim().max(EXIT_TEXT_LIMIT),
  signed: z.boolean(),
});
export const decision = z.discriminatedUnion("action", [
  batch.extend({ action: z.literal("undo") }),
  batch.extend({ action: z.literal("confirm") }),
  batch.extend({ action: z.literal("unconfirm") }),
  batch.extend({ action: z.literal("move"), planId: id, planVersion: z.number().int().positive() }),
  batch.extend({ action: z.literal("undoMove") }),
  batch.extend({ action: z.literal("exit"), ...exitFields.shape }),
  batch.extend({ action: z.literal("completeExit"), ...exitFields.partial().shape }),
  batch.extend({ action: z.literal("undoExit") }),
  batch.extend({ action: z.literal("finish") }),
  batch.extend({ action: z.literal("changeTrack"), stageId: id }),
  batch.extend({ action: z.literal("stage"), stageId: id }),
]);
export const review = scope.extend({
  roomIds: z.array(id).min(1).optional(),
  studentIds: z.array(id).min(1).optional(),
  selection: selection.optional(),
});
export type Decision = z.infer<typeof decision>;
export type Review = z.infer<typeof review>;
export type Settings = z.infer<typeof settings>;
