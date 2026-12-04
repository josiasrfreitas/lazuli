import { Prisma } from "@lazuli/db/prisma";
import { MATERIAL_REMINDER_DAYS } from "@lazuli/domain";

export type MaterialOutlook = {
  enrollmentId: string;
  status: "ACQUIRE" | "DEFINE_STAGE" | "ACQUIRED" | "CONTINUES" | "LATER" | "NO_PLAN" | "TRACK_END";
  name: string | null;
  stageId: string | null;
};

/** One academic material outlook per current enrollment, across all of the student's contracts. */
export function enrollmentMaterialOutlook(studentId: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`
    SELECT e.id, successor.id AS stage_id, successor.name, timing.ends_on,
      CASE
        WHEN successor.id = pg.stage_id THEN 'CONTINUES'
        WHEN successor.id IS NOT NULL AND EXISTS (
          SELECT 1 FROM "Contract" c JOIN "Order" o ON o.contract_id=c.id JOIN "MaterialOrder" m ON m.order_id=o.id
          WHERE c.student_id=e.student_id AND c.deleted_at IS NULL AND o.deleted_at IS NULL AND o.cancelled_at IS NULL
            AND (m.stage_id=successor.id OR EXISTS (SELECT 1 FROM "MaterialOrderItem" i WHERE i.order_id=o.id AND i.stage_id=successor.id))
        ) THEN 'ACQUIRED'
        WHEN successor.id IS NULL AND cl.schedule_type='PERSONALIZED' THEN 'TRACK_END'
        WHEN timing.ends_on IS NULL THEN 'NO_PLAN'
        WHEN timing.ends_on > params.today + ${MATERIAL_REMINDER_DAYS}::int THEN 'LATER'
        WHEN successor.id IS NULL THEN 'DEFINE_STAGE'
        ELSE 'ACQUIRE'
      END AS status
    FROM "Enrollment" e JOIN "Class" cl ON cl.id=e.class_id
    JOIN "Semester" sem ON sem.id=cl.semester_id
    JOIN "PedagogicalProgress" pg ON pg.enrollment_id=e.id AND pg.deleted_at IS NULL AND pg.start_date <= params.today AND (pg.end_date IS NULL OR pg.end_date > params.today)
    JOIN "Stage" current_stage ON current_stage.id=pg.stage_id
    LEFT JOIN "StagePlan" plan ON plan.id=pg.stage_plan_id AND plan.stage_id=pg.stage_id AND plan.student_id=e.student_id AND plan.deleted_at IS NULL
    CROSS JOIN LATERAL (SELECT CASE WHEN cl.schedule_type<>'PERSONALIZED' THEN sem.end_date ELSE plan.planned_end_on END AS ends_on) timing
    LEFT JOIN "Stage" successor ON successor.deleted_at IS NULL AND successor.id=COALESCE(
      (SELECT sp.stage_id FROM "SemesterPlacement" sp JOIN "Semester" dest ON dest.id=sp.semester_id WHERE cl.schedule_type<>'PERSONALIZED' AND sp.source_enrollment_id=e.id AND sp.deleted_at IS NULL AND sp.declined_at IS NULL AND dest.deleted_at IS NULL AND COALESCE(sp.effective_date,dest.start_date)>params.today ORDER BY dest.start_date,sp.effective_date,sp.id LIMIT 1),
      (SELECT st.id FROM "Stage" st WHERE st.track_id=current_stage.track_id AND st.sequence>current_stage.sequence AND st.deleted_at IS NULL ORDER BY st.sequence LIMIT 1))
    WHERE e.student_id=${studentId} AND e.deleted_at IS NULL AND cl.deleted_at IS NULL AND sem.deleted_at IS NULL
      AND e.entry_date <= params.today AND (e.exit_date IS NULL OR e.exit_date > params.today)
  `;
}

export function upcomingMaterial(studentId: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`
    SELECT book.name FROM (${enrollmentMaterialOutlook(studentId)}) book
    WHERE book.status='ACQUIRE' ORDER BY book.ends_on, book.id LIMIT 1
  `;
}
