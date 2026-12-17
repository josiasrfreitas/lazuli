import { Prisma, type FormationExitRiskReason } from "@lazuli/db/prisma";
import type { TransactionClient } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";

import { planSemesters } from "./continuity-forecast.js";

type Origin = { reason: FormationExitRiskReason | null; students: number };
export type ExitGroup = { total: number; reasons: Origin[] };
export type ExitReasons = {
  /** Where a risk is recorded: the plan of the next semester, or else of the current one. */
  semesterId: string | null;
  /** Left since the current semester started, or has the exit already recorded. */
  leaving: ExitGroup;
  /** Under an active risk, and not leaving. */
  atRisk: ExitGroup;
};

// An exit transferred to another class is not an exit; a scheduled one may carry no reason at all.
const scheduledExit = Prisma.sql`EXISTS (SELECT FROM "EnrollmentAction" a
  WHERE a.enrollment_id=e.id AND a.deleted_at IS NULL AND a.kind='EXIT' AND a.status='SCHEDULED'
    AND coalesce(a.exit_reason,'DROPPED')='DROPPED')`;

/**
 * Why students leave, apart from how many continue (`continuity-forecast.ts`): neither reads the
 * other. Each student counts once, in one group only.
 *
 * Only a risk records a structured reason, so a student's reason is the latest one chosen in a
 * risk still standing. A risk resolved before the exit does not explain it. Free text is never
 * classified: without a structured reason the student counts under `null`.
 */
export async function exitReasons(db: TransactionClient, now: Date): Promise<ExitReasons> {
  const today = saoPauloDateOnly(now);
  const rows = await db.$queryRaw<
    {
      semesterId: string | null;
      leaving: boolean | null;
      reason: Origin["reason"];
      students: number;
    }[]
  >`
    WITH ${planSemesters(today)}, places AS (
      SELECT p.id,p.student_id,p.semester_id=(SELECT id FROM next) AS ahead,
        p.source_progress_id IS NOT NULL AS sourced,p.declined_at IS NOT NULL AS declined,
        p.exit_risk_active OR p.continuity='LEAVING' AS risk
      FROM "SemesterPlacement" p
      WHERE p.deleted_at IS NULL
        AND (p.semester_id=(SELECT id FROM next) OR p.semester_id=(SELECT id FROM current))
    ), enrollments AS (
      SELECT e.student_id,
        (e.exit_date IS NULL OR e.exit_date>${today}::date) AND NOT ${scheduledExit} AS live,
        ${scheduledExit} OR (e.exit_reason='DROPPED' AND e.exit_date<=${today}::date
          AND e.exit_date>=(SELECT start_date FROM current)) AS dropped
      FROM "Enrollment" e JOIN "Class" c ON c.id=e.class_id AND c.deleted_at IS NULL
      WHERE e.deleted_at IS NULL AND e.exit_reason IS DISTINCT FROM 'CORRECTION'
    ), leaving AS (
      SELECT student_id FROM enrollments GROUP BY student_id
        HAVING bool_or(dropped) AND NOT bool_or(live)
      UNION
      SELECT student_id FROM places WHERE ahead AND sourced GROUP BY student_id
        HAVING bool_and(declined)
    ), at_risk AS (
      SELECT DISTINCT p.student_id FROM places p
      WHERE p.risk AND NOT p.declined
        -- A place in the next semester inherits the risk and then follows its own course.
        AND (p.ahead IS TRUE
          OR NOT EXISTS (SELECT FROM places n WHERE n.student_id=p.student_id AND n.ahead))
        AND p.student_id NOT IN (SELECT student_id FROM leaving)
    ), students AS (
      SELECT student_id,true AS leaving FROM leaving UNION ALL SELECT student_id,false FROM at_risk
    ), origins AS (
      SELECT students.leaving,(
        SELECT ev.risk_reason FROM "SemesterPlacementEvent" ev JOIN places p ON p.id=ev.placement_id
        WHERE p.student_id=students.student_id AND ev.kind='RISK' AND ev.risk_reason IS NOT NULL
          AND NOT EXISTS (
            SELECT FROM "SemesterPlacementEvent" done JOIN places d ON d.id=done.placement_id
            WHERE d.student_id=students.student_id AND done.kind='REVIEW'
              AND done.reassessment='RESOLVED' AND done.created_at>ev.created_at
          )
        ORDER BY ev.created_at DESC,ev.id DESC LIMIT 1
      ) AS reason
      FROM students
      JOIN "Student" st ON st.id=students.student_id AND st.deleted_at IS NULL
    ), totals AS (
      SELECT leaving,reason,count(*)::int AS students FROM origins GROUP BY leaving,reason
    )
    SELECT coalesce((SELECT id FROM next),(SELECT id FROM current)) AS "semesterId",
      totals.leaving,totals.reason,coalesce(totals.students,0)::int AS students
    FROM (SELECT 1) one LEFT JOIN totals ON true
    ORDER BY totals.reason IS NULL,totals.students DESC,totals.reason`;
  const group = (leaving: boolean): ExitGroup => {
    const reasons = rows
      .filter((row) => row.leaving === leaving)
      .map(({ reason, students }) => ({ reason, students }));
    return { total: reasons.reduce((sum, { students }) => sum + students, 0), reasons };
  };
  return {
    semesterId: rows[0]?.semesterId ?? null,
    leaving: group(true),
    atRisk: group(false),
  };
}
