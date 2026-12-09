import { Prisma } from "@lazuli/db/prisma";
import { ACADEMIC_COMPETENCES, ACADEMIC_PASS_SCORE, MATERIAL_REMINDER_DAYS } from "@lazuli/domain";

export type MaterialOutlook = {
  enrollmentId: string;
  status: "ACQUIRE" | "ACQUIRED" | "REPEAT" | "LATER" | "NO_PLAN" | "TRACK_END";
  name: string | null;
  code: string | null;
  stageId: string | null;
};

/**
 * One material outlook per current enrollment, across all of the student's contracts.
 * The stage's own schedule (StagePlan) decides timing for Regular and PPT alike; the semester does
 * not. A student who reached the end of the schedule without passing grades keeps the same book.
 * The book is the stage the organization already placed the student in for a later period, when
 * there is one (a placement in the same stage is a planned repeat); otherwise the track successor.
 */
export function enrollmentMaterialOutlook(studentId: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`
    SELECT e.id, successor.id AS stage_id, successor.name, successor.internal_code AS code, plan.planned_end_on AS ends_on,
      CASE
        WHEN destination.stage_id = pg.stage_id THEN 'REPEAT'
        WHEN plan.planned_end_on <= params.today AND (
          COALESCE(grade.decision = 'REPEAT' AND grade.confirmed, false)
          OR (grade.decision IS DISTINCT FROM 'APPROVED' AND COALESCE(grade.low, false))
        ) THEN 'REPEAT'
        WHEN successor.id IS NULL THEN 'TRACK_END'
        WHEN EXISTS (
          SELECT 1 FROM "Contract" c JOIN "Order" o ON o.contract_id=c.id JOIN "MaterialOrder" m ON m.order_id=o.id
          WHERE c.student_id=e.student_id AND c.deleted_at IS NULL AND o.deleted_at IS NULL AND o.cancelled_at IS NULL
            AND (m.stage_id=successor.id OR EXISTS (SELECT 1 FROM "MaterialOrderItem" i WHERE i.order_id=o.id AND i.stage_id=successor.id))
        ) THEN 'ACQUIRED'
        WHEN plan.id IS NULL THEN 'NO_PLAN'
        WHEN plan.planned_end_on > params.today + ${MATERIAL_REMINDER_DAYS}::int THEN 'LATER'
        ELSE 'ACQUIRE'
      END AS status
    FROM "Enrollment" e JOIN "Class" cl ON cl.id=e.class_id
    JOIN "PedagogicalProgress" pg ON pg.enrollment_id=e.id AND pg.deleted_at IS NULL AND pg.start_date <= params.today AND (pg.end_date IS NULL OR pg.end_date > params.today)
    JOIN "Stage" current_stage ON current_stage.id=pg.stage_id
    LEFT JOIN "StagePlan" plan ON plan.deleted_at IS NULL AND plan.stage_id=pg.stage_id AND (
      (cl.schedule_type='PERSONALIZED' AND plan.id=pg.stage_plan_id AND plan.student_id=e.student_id)
      OR (cl.schedule_type<>'PERSONALIZED' AND plan.class_id=cl.id))
    LEFT JOIN LATERAL (
      SELECT a.decision, a.confirmed_at IS NOT NULL AS confirmed,
        (SELECT count(*) = ${ACADEMIC_COMPETENCES.length} AND bool_or(score.effective < ${ACADEMIC_PASS_SCORE})
         FROM (
           SELECT COALESCE(max(g.score) FILTER (WHERE g.phase='RECOVERY'),
             (max(g.score) FILTER (WHERE g.phase='BLOCK_ONE') + max(g.score) FILTER (WHERE g.phase='BLOCK_TWO')) / 2) AS effective
           FROM "AssessmentGrade" g WHERE g.assessment_id=a.id AND g.deleted_at IS NULL GROUP BY g.competence
         ) score WHERE score.effective IS NOT NULL) AS low
      FROM "StageAssessment" a WHERE a.id=pg.assessment_id AND a.deleted_at IS NULL
    ) grade ON true
    LEFT JOIN LATERAL (
      SELECT sp.stage_id FROM "SemesterPlacement" sp JOIN "Semester" dest ON dest.id=sp.semester_id
      JOIN "Stage" placed ON placed.id=sp.stage_id AND placed.deleted_at IS NULL
      WHERE sp.source_enrollment_id=e.id AND sp.deleted_at IS NULL AND sp.declined_at IS NULL AND dest.deleted_at IS NULL
        AND COALESCE(sp.effective_date, dest.start_date) > params.today
      ORDER BY dest.start_date, sp.effective_date, sp.id LIMIT 1
    ) destination ON true
    LEFT JOIN "Stage" successor ON successor.id=COALESCE(
      NULLIF(destination.stage_id, pg.stage_id),
      (SELECT st.id FROM "Stage" st WHERE st.track_id=current_stage.track_id AND st.sequence>current_stage.sequence AND st.deleted_at IS NULL ORDER BY st.sequence LIMIT 1))
    WHERE e.student_id=${studentId} AND e.deleted_at IS NULL AND cl.deleted_at IS NULL
      AND e.entry_date <= params.today AND (e.exit_date IS NULL OR e.exit_date > params.today)
  `;
}

export function upcomingMaterial(studentId: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`
    SELECT book.name FROM (${enrollmentMaterialOutlook(studentId)}) book
    WHERE book.status='ACQUIRE' ORDER BY book.ends_on, book.id LIMIT 1
  `;
}
