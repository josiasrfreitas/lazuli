import { Prisma } from "@lazuli/db/prisma";
import { ACADEMIC_COMPETENCES, ACADEMIC_PASS_SCORE, MATERIAL_REMINDER_DAYS } from "@lazuli/domain";
import type { FinanceDatabase } from "./shared.js";

export type MaterialOutlook = {
  enrollmentId: string;
  status:
    | "ACQUIRE"
    | "ACQUIRED"
    | "AWAITING_PAYMENT"
    | "REPEAT"
    | "LATER"
    | "NO_PLAN"
    | "TRACK_END";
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
        WHEN sale.paid THEN 'ACQUIRED'
        WHEN sale.sold THEN 'AWAITING_PAYMENT'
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
    -- Same rule as materialSalePaid: a receivable only plans the payment. The book is acquired once
    -- any installment received a net payment, or when nothing is left to collect.
    LEFT JOIN LATERAL (
      SELECT count(*) > 0 AS sold, COALESCE(bool_or(paid.settled), false) AS paid
      FROM (${studentOrders(Prisma.sql`e.student_id`)}) owned JOIN "Order" o ON o.id=owned.id JOIN "MaterialOrder" m ON m.order_id=o.id
      CROSS JOIN LATERAL (
        SELECT COALESCE(bool_or(line.net > 0), false)
          OR COALESCE(bool_and(line.waived OR line.amount <= 0), true) AS settled
        FROM (
          SELECT inst.amount_cents AS amount, inst.waived_at IS NOT NULL AS waived,
            COALESCE((
              SELECT sum(pa.amount_cents - COALESCE((
                SELECT sum(ra.amount_cents) FROM payment_reversal_allocations ra
                JOIN payment_reversals pr ON pr.id=ra.payment_reversal_id AND pr.deleted_at IS NULL
                WHERE ra.payment_allocation_id=pa.id AND ra.deleted_at IS NULL), 0))
              FROM "PaymentAllocation" pa JOIN "PaymentEntry" pe ON pe.id=pa.payment_entry_id AND pe.deleted_at IS NULL
              WHERE pa.installment_id=inst.id AND pa.deleted_at IS NULL), 0) AS net
          FROM "Installment" inst WHERE inst.order_id=o.id AND inst.deleted_at IS NULL
        ) line
      ) paid
      WHERE o.deleted_at IS NULL AND o.cancelled_at IS NULL
        AND (m.stage_id=successor.id OR EXISTS (SELECT 1 FROM "MaterialOrderItem" i WHERE i.order_id=o.id AND i.stage_id=successor.id))
    ) sale ON true
    WHERE e.student_id=${studentId} AND e.deleted_at IS NULL AND cl.deleted_at IS NULL
      AND e.entry_date <= params.today AND (e.exit_date IS NULL OR e.exit_date > params.today)
  `;
}

/** The current enrollments that keep the same book, by the same rule as the lists. */
export async function repeatingEnrollments(
  database: FinanceDatabase,
  { studentId, asOf }: { studentId: string; asOf: string },
): Promise<Set<string>> {
  const rows = await database.$queryRaw<{ id: string }[]>(Prisma.sql`
    WITH params AS (SELECT ${asOf}::date AS today)
    SELECT book.id FROM params
    CROSS JOIN LATERAL (${enrollmentMaterialOutlook(Prisma.sql`${studentId}::uuid`)}) book
    WHERE book.status='REPEAT'
  `);
  return new Set(rows.map(({ id }) => id));
}

/** The student's orders, in contracts or sold without one. */
export function studentOrders(studentId: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`
    SELECT so.id FROM "Order" so JOIN "Contract" sc ON sc.id=so.contract_id
    WHERE sc.student_id=${studentId} AND sc.deleted_at IS NULL
    UNION ALL
    SELECT sb.order_id FROM "OrderBeneficiary" sb
    WHERE sb.student_id=${studentId} AND sb.deleted_at IS NULL
  `;
}

/** Who has a book to buy now: the rule of the list's own line. Reads the query's `params`. */
export function needsBook(studentId: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`EXISTS (
    SELECT 1 FROM params CROSS JOIN LATERAL (${enrollmentMaterialOutlook(studentId)}) book
    WHERE book.status='ACQUIRE')`;
}

/**
 * The contract `c`, still running, has a semester whose book nobody chose; or it says nothing of
 * books, and no current class of the student tells which one comes next. Reads the query's `params`.
 */
export function bookToSet(): Prisma.Sql {
  return Prisma.sql`(c.terminated_at IS NULL AND c.ends_on >= (SELECT today FROM params) AND (
    EXISTS (SELECT 1 FROM "ContractBook" b WHERE b.contract_id=c.id AND b.stage_id IS NULL)
    OR (NOT EXISTS (SELECT 1 FROM "ContractBook" b WHERE b.contract_id=c.id)
      AND NOT EXISTS (
        SELECT 1 FROM "Order" o JOIN "MaterialOrder" m ON m.order_id=o.id
        WHERE o.deleted_at IS NULL AND o.cancelled_at IS NULL
          AND (o.contract_id=c.id OR (o.contract_id IS NULL AND o.registration_id=c.registration_id)))
      AND NOT EXISTS (
        SELECT 1 FROM params CROSS JOIN LATERAL (${enrollmentMaterialOutlook(Prisma.sql`c.student_id`)}) book))
  ))`;
}

export function upcomingMaterial(studentId: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`
    SELECT book.name FROM (${enrollmentMaterialOutlook(studentId)}) book
    WHERE book.status='ACQUIRE' ORDER BY book.ends_on, book.id LIMIT 1
  `;
}
