import { z, civilDateSchema } from "@lazuli/validators";
const id = z.string().uuid();
const mode = z.enum(["hold", "warn", "off"]);
const threshold = z.number().min(0).max(100);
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
  minimum: z.number().int().min(1).max(50),
  criteria,
});
const selection = z
  .array(z.object({ id, version: z.number().int().positive() }))
  .min(1)
  .max(1000)
  .refine(
    (items) => new Set(items.map((item) => item.id)).size === items.length,
    "Selecione cada proposta uma vez.",
  );
export const batch = scope.extend({ selection });
export const decision = z.discriminatedUnion("action", [
  batch.extend({ action: z.literal("confirm") }),
  batch.extend({ action: z.literal("unconfirm") }),
  batch.extend({ action: z.literal("move"), planId: id, planVersion: z.number().int().positive() }),
  batch.extend({ action: z.literal("undoMove") }),
  batch.extend({
    action: z.literal("exit"),
    reason: z.string().trim().min(1).max(1200),
    lastDay: civilDateSchema,
    informedBy: z.string().trim().max(240).nullish(),
    pending: z.string().trim().max(1200),
    signed: z.boolean(),
  }),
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
