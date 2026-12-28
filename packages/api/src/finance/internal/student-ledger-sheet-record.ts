import type { Prisma } from "@lazuli/db";
import { ledgerSheetSchema, studentStatusSchema, z } from "@lazuli/validators";

const id = z.string().uuid();
const writtenSchema = z.object({
  input: ledgerSheetSchema,
  contractId: id.nullable(),
  /** The enrollment was already there, and only its contract is of this change. */
  onlyContract: z.boolean().default(false),
  /** The enrollment was already there, and only its first class is of this change. */
  onlyClass: z.boolean().default(false),
  payerId: id.nullable(),
  /** Finds what was done to the proposals of the class formation. */
  moveId: id,
  /** The entry that the change of class recorded. */
  entryActionId: id.nullable(),
  /** The stage left inside the same class, which goes on when this is undone. */
  leftProgressId: id.nullable(),
  /** Classes entered without leaving another one. */
  stays: z.array(z.object({ stayId: id, to: z.string().nullable(), actionIds: z.array(id) })),
  /** Classes of other enrollments held where they were, and why they were there. */
  pins: z.array(z.object({ registrationId: id, enrollmentId: id, reason: z.string() })),
  status: z.object({ before: studentStatusSchema, after: studentStatusSchema }).nullable(),
});
/** What writing an enrollment did around the charges, as the change keeps it. */
export type WrittenSheet = z.infer<typeof writtenSchema>;

export const readWritten = (value: Prisma.JsonValue): WrittenSheet => writtenSchema.parse(value);
