import { placementRisk } from "@lazuli/db/placement-risk";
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

/** When each risk was raised or closed, and which places of two semesters share one. */
const risks = Prisma.sql`signals AS (
      SELECT ev.placement_id,ev.created_at,ev.kind='RISK' OR ev.reassessment<>'RESOLVED' AS raised
      FROM "SemesterPlacementEvent" ev JOIN places ON places.id=ev.placement_id
      WHERE ev.kind='RISK' OR (ev.kind='REVIEW' AND ev.reassessment IS NOT NULL)
      UNION ALL
      -- "Possible exit" is marked on the place itself, so its revisions say when it changed.
      SELECT placement_id,created_at,leaving IS TRUE FROM (
        SELECT r.placement_id,r.created_at,r.action,r.snapshot->>'continuity'='LEAVING' AS leaving,
          lag(r.snapshot->>'continuity'='LEAVING')
            OVER (PARTITION BY r.placement_id ORDER BY r.version) AS before,
          r.snapshot->>'exitRiskActive'='true' AS risk
        FROM "SemesterPlacementRevision" r JOIN places ON places.id=r.placement_id
        WHERE r.deleted_at IS NULL
      ) marks
      WHERE (leaving AND action='CONTINUITY') OR (before AND leaving IS NOT TRUE AND risk IS NOT TRUE)
    ), twins AS (
      -- Preparing a semester copies the open risk of the same track. The copy and the original are
      -- one risk until either is raised again: what came before the copy, either of them resolves.
      SELECT old.id AS old_id,new.id AS new_id,new.created_at AS copied_at,
        new.declined AS declined
      FROM places old JOIN places new ON new.student_id=old.student_id AND new.ahead
        AND new.track_id IS NOT DISTINCT FROM old.track_id
      JOIN "SemesterPlacementRevision" initial ON initial.placement_id=new.id
        AND initial.version=1 AND initial.deleted_at IS NULL
        AND initial.action IN ('INHERITED','CARRIED_FORWARD')
        AND (initial.snapshot->>'exitRiskActive'='true' OR initial.snapshot->>'continuity'='LEAVING')
      WHERE old.ahead IS NOT TRUE
    )`;

/** The latest reason chosen in a risk of the student that nobody resolved afterwards. */
const latestReason = Prisma.sql`(
        SELECT ev.risk_reason FROM "SemesterPlacementEvent" ev JOIN places p ON p.id=ev.placement_id
        WHERE p.student_id=students.student_id AND ev.kind='RISK' AND ev.risk_reason IS NOT NULL
          AND NOT EXISTS (
            SELECT FROM signals s LEFT JOIN twins
              ON twins.old_id=p.id AND twins.new_id=s.placement_id AND ev.created_at<=twins.copied_at
            WHERE NOT s.raised AND s.created_at>ev.created_at
              AND (s.placement_id=p.id OR twins.old_id IS NOT NULL)
          )
        ORDER BY ev.created_at DESC,ev.id DESC LIMIT 1
      )`;

const preferredReason = Prisma.sql`coalesce((
        SELECT p."exitReasonCode" FROM places p
        WHERE students.leaving AND p.student_id=students.student_id AND p.declined
          AND p."exitReasonCode" IS NOT NULL
        ORDER BY p.declined_at DESC,p.id DESC LIMIT 1
      ),${latestReason})`;

/**
 * Why students leave, apart from how many continue (`continuity-forecast.ts`): neither reads the
 * other. Each student counts once, in one group only.
 *
 * Prefer the latest structured exit reason, falling back to the latest reason chosen in a
 * risk still standing. A risk resolved before the exit does not explain it, and resolving the risk of
 * one place says nothing about another place of the student. Free text is never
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
      SELECT p.id,p.student_id,p.track_id,p.created_at,p.declined_at,p."exitReasonCode",p.semester_id=(SELECT id FROM next) AS ahead,
        p.source_progress_id IS NOT NULL AS sourced,p.declined_at IS NOT NULL AS declined,
        ${Prisma.raw(placementRisk("p"))} OR p.continuity='LEAVING' AS risk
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
    ), ${risks}, raised AS (
      SELECT placement_id,max(created_at) AS at FROM signals WHERE raised GROUP BY placement_id
    ), at_risk AS (
      SELECT DISTINCT p.student_id FROM places p LEFT JOIN raised ON raised.placement_id=p.id
      WHERE p.risk AND NOT p.declined
        AND p.student_id NOT IN (SELECT student_id FROM leaving)
        AND NOT EXISTS (
          SELECT FROM twins WHERE twins.old_id=p.id AND (twins.declined
            OR (coalesce(raised.at,twins.copied_at)<=twins.copied_at AND EXISTS (
              SELECT FROM signals s WHERE s.placement_id=twins.new_id AND NOT s.raised)))
        )
        AND NOT EXISTS (
          SELECT FROM twins JOIN signals s ON s.placement_id=twins.old_id AND NOT s.raised
            AND s.created_at>twins.copied_at
          WHERE twins.new_id=p.id AND raised.at IS NULL
        )
    ), students AS (
      SELECT student_id,true AS leaving FROM leaving UNION ALL SELECT student_id,false FROM at_risk
    ), origins AS (
      SELECT students.leaving,${preferredReason} AS reason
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
