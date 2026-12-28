import { z } from "zod";

const MIN_REASON_LENGTH = 5;
const MAX_REASON_LENGTH = 2000;

export const studentDeletionSchema = z
  .object({
    id: z.string().uuid(),
    /** What the preview showed; a record that changed since then must be reviewed again. */
    version: z.string().min(1),
    reason: z
      .string()
      .trim()
      .min(MIN_REASON_LENGTH, "Explique o motivo em pelo menos 5 letras.")
      .max(MAX_REASON_LENGTH),
  })
  .strict();
export type StudentDeletion = z.infer<typeof studentDeletionSchema>;
