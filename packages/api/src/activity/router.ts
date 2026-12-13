import { CAPABILITIES } from "@lazuli/auth/capabilities";
import { activityListSchema } from "@lazuli/validators";
import { capabilityProcedure, router } from "../trpc/init.js";
import { assertCapability } from "../trpc/rbac.js";
import { listActivity } from "./read.js";

/*
 * The activity log records operations of every data class, so the whole log requires every
 * capability: SYSTEM_ADMIN and ADMIN. The one narrower reading is a single student's financial
 * history (`financialStudentId`, scoped in `student-financial-scope.ts`), which belongs to
 * contracts and receivables alone.
 */
const wholeLogProcedure = capabilityProcedure(...CAPABILITIES);

export const activityRouter = router({
  list: capabilityProcedure("contracts-receivables")
    .input(activityListSchema)
    .query(({ ctx, input }) => {
      if (input.financialStudentId === undefined) assertCapability(ctx.staffUser, ...CAPABILITIES);
      return listActivity(ctx.db, { input, now: ctx.now ?? new Date() });
    }),
  actors: wholeLogProcedure.query(async ({ ctx }) => {
    const rows = await ctx.db.activityEvent.findMany({
      where: { deletedAt: null, actorId: { not: null } },
      distinct: ["actorId"],
      select: { actorId: true, actorName: true },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    });
    return rows
      .flatMap((row) => (row.actorId ? [{ id: row.actorId, name: row.actorName }] : []))
      .toSorted((left, right) => left.name.localeCompare(right.name, "pt-BR"));
  }),
});
