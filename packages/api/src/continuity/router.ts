import { continuitySaveInputSchema, continuityUndoInputSchema, z } from "@lazuli/validators";
import { TRACK_ENROLLMENT_CONFLICT_MESSAGE } from "../enrollment/errors.js";
import type { Context, StaffUser } from "../trpc/context.js";
import { badRequest } from "../trpc/errors.js";
import { adminProcedure, router } from "../trpc/init.js";
import type { ContinuityContext } from "./data.js";
import { readContinuity } from "./read.js";
import { saveContinuity } from "./save.js";
import { undoContinuity } from "./undo.js";

const TRANSACTION_TIMEOUT_MS = 30_000;

const context = (ctx: {
  db: Context["db"];
  staffUser: StaffUser;
  now?: Date | undefined;
}): ContinuityContext => ({
  database: ctx.db,
  staffUser: ctx.staffUser,
  now: ctx.now ?? new Date(),
});

const continuityProcedure = adminProcedure.use(async ({ next }) => {
  const result = await next();
  if (!result.ok && result.error.message.includes("Enrollment_active_student_track_key"))
    throw badRequest(TRACK_ENROLLMENT_CONFLICT_MESSAGE);
  return result;
});

/** How one student goes on: where they stand, the next class, the books and the contract. */
export const continuityRouter = router({
  read: continuityProcedure
    .input(z.object({ studentId: z.string().uuid() }))
    .query(({ ctx, input }) => readContinuity(context(ctx), input.studentId)),
  save: continuityProcedure.input(continuitySaveInputSchema).mutation(({ ctx, input }) =>
    ctx.db.$transaction((database) => saveContinuity({ ...context(ctx), database }, input), {
      timeout: TRANSACTION_TIMEOUT_MS,
    }),
  ),
  undo: continuityProcedure.input(continuityUndoInputSchema).mutation(({ ctx, input }) =>
    ctx.db.$transaction((database) => undoContinuity({ ...context(ctx), database }, input), {
      timeout: TRANSACTION_TIMEOUT_MS,
    }),
  ),
});
