import type { DatabaseClient } from "@lazuli/db";
import { Prisma } from "@lazuli/db/prisma";
import { saoPauloDateOnly } from "@lazuli/domain";
import { prepareProgramPlan } from "./write.js";

const PLAN_TIMEOUT_MILLISECONDS = 30_000;
const MISSING_PROGRAM = "programação deste estágio ainda não foi importada";
type Target = { classId: string; progressId: string | null };
export type StagePlanSweep = { created: number; withoutProgram: number; failed: number };

/**
 * Every current stage attempt gets its schedule as soon as the worker sees it: the class plan for
 * Regular/VIP and the individual plan for PPT. A stage without an imported program stays without a
 * schedule; the home planning pending lists it until the program exists.
 */
export async function ensureStagePlans(
  database: DatabaseClient,
  { now, onError }: { now: Date; onError?: (error: Error) => void },
): Promise<StagePlanSweep> {
  // Attributed to the oldest enabled administrator, as no system identity exists.
  const actor = await database.user.findFirst({
    where: { role: { in: ["SYSTEM_ADMIN", "ADMIN"] }, isEnabled: true },
    orderBy: [{ role: "asc" }, { createdAt: "asc" }],
    select: { id: true, name: true, email: true, role: true, isEnabled: true },
  });
  const sweep: StagePlanSweep = { created: 0, withoutProgram: 0, failed: 0 };
  if (!actor) return sweep;
  for (const target of await missingPlans(database, now)) {
    try {
      await database.$transaction(
        (transaction) =>
          prepareProgramPlan(
            { database: transaction, staffUser: actor, now },
            {
              classId: target.classId,
              ...(target.progressId ? { progressId: target.progressId } : {}),
            },
          ),
        { timeout: PLAN_TIMEOUT_MILLISECONDS },
      );
      sweep.created += 1;
    } catch (error) {
      if (error instanceof Error && error.message.includes(MISSING_PROGRAM)) {
        sweep.withoutProgram += 1;
      } else {
        sweep.failed += 1;
        if (error instanceof Error) onError?.(error);
      }
    }
  }
  return sweep;
}

/** Current attempts still without their schedule; read-only, so tests can check discovery. */
export async function missingPlans(database: DatabaseClient, now: Date): Promise<Target[]> {
  const today = saoPauloDateOnly(now);
  return database.$queryRaw<Target[]>(Prisma.sql`
    WITH current AS (
      SELECT cl.id AS class_id, cl.schedule_type, pg.id AS progress_id, pg.stage_id, pg.stage_plan_id, e.student_id
      FROM "Enrollment" e
      JOIN "Class" cl ON cl.id = e.class_id AND cl.deleted_at IS NULL
      JOIN "PedagogicalProgress" pg ON pg.enrollment_id = e.id AND pg.deleted_at IS NULL
        AND pg.start_date <= ${today}::date AND (pg.end_date IS NULL OR pg.end_date > ${today}::date)
      WHERE e.deleted_at IS NULL AND e.entry_date <= ${today}::date
        AND (e.exit_date IS NULL OR e.exit_date > ${today}::date)
    )
    SELECT current.class_id AS "classId", current.progress_id AS "progressId" FROM current
    WHERE current.schedule_type = 'PERSONALIZED' AND NOT EXISTS (
      SELECT 1 FROM "StagePlan" plan WHERE plan.id = current.stage_plan_id AND plan.deleted_at IS NULL
        AND plan.stage_id = current.stage_id AND plan.student_id = current.student_id)
    UNION
    SELECT DISTINCT current.class_id, NULL::uuid FROM current
    WHERE current.schedule_type <> 'PERSONALIZED' AND NOT EXISTS (
      SELECT 1 FROM "StagePlan" plan WHERE plan.class_id = current.class_id AND plan.deleted_at IS NULL)
  `);
}
