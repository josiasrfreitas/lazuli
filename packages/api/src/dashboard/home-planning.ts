import type { TransactionClient } from "@lazuli/db";
import { Prisma } from "@lazuli/db/prisma";
import { saoPauloDateOnly } from "@lazuli/domain";
import { linkItem, type HomeItem } from "./home-model.js";

type PlanningRow = { rank: number; id: string; title: string; detail: string; href: string };

/**
 * Classes whose plan has items outside the period, then stages in use without an imported program:
 * those students stay without a schedule until the program exists.
 */
export async function readPlanningPending(
  database: TransactionClient,
  { skip, take, now }: { skip: number; take: number; now: Date },
): Promise<{ total: number; items: HomeItem[] }> {
  const today = saoPauloDateOnly(now);
  const pending = Prisma.sql`
    SELECT 1 AS rank, c.id, c.portal_class_name AS title,
           semester.name || ' · ' || COUNT(*)::int || CASE WHEN COUNT(*) = 1 THEN ' item fora' ELSE ' itens fora' END || ' do período letivo' AS detail,
           '/turmas/' || c.id || '?secao=planejamento&voltar=%2F' AS href
    FROM "StagePlanItem" item
    JOIN "StagePlan" plan ON plan.id = item.plan_id
    JOIN "Class" c ON c.id = plan.class_id
    JOIN "Semester" semester ON semester.id = c.semester_id
    WHERE item.deleted_at IS NULL AND plan.deleted_at IS NULL
      AND c.deleted_at IS NULL AND semester.deleted_at IS NULL
      AND (item.planned_on < semester.start_date OR item.planned_on > semester.end_date)
      AND NOT EXISTS (
        SELECT 1 FROM "ClassSession" extra
        WHERE extra.class_id = c.id AND extra.date = item.planned_on
          AND extra.appointment_series_id IS NOT NULL AND extra.deleted_at IS NULL
          AND extra.status = 'SCHEDULED'
      )
    GROUP BY c.id, c.portal_class_name, semester.name
    UNION ALL
    SELECT 2, (array_agg(st.id))[1], st.name || CASE WHEN cl.schedule_type = 'PERSONALIZED' THEN ' · PPT' ELSE ' · Regular' END,
           'Programação não importada · ' || COUNT(DISTINCT e.student_id)::int ||
             CASE WHEN COUNT(DISTINCT e.student_id) = 1 THEN ' aluno sem cronograma' ELSE ' alunos sem cronograma' END,
           '/estagios'
    FROM "Enrollment" e
    JOIN "Class" cl ON cl.id = e.class_id AND cl.deleted_at IS NULL
    JOIN "PedagogicalProgress" pg ON pg.enrollment_id = e.id AND pg.deleted_at IS NULL
      AND pg.start_date <= ${today}::date AND (pg.end_date IS NULL OR pg.end_date > ${today}::date)
    JOIN "Stage" st ON st.id = pg.stage_id
    WHERE e.deleted_at IS NULL AND e.entry_date <= ${today}::date
      AND (e.exit_date IS NULL OR e.exit_date > ${today}::date)
      AND NOT EXISTS (
        SELECT 1 FROM "TeachingProgram" program WHERE program.stage_id = st.id
          AND program.schedule_type = cl.schedule_type AND program.deleted_at IS NULL AND program.retired_at IS NULL)
      -- A manual schedule, or one from a since-retired program, still serves the student.
      AND NOT EXISTS (
        SELECT 1 FROM "StagePlan" plan WHERE plan.deleted_at IS NULL AND (
          (cl.schedule_type = 'PERSONALIZED' AND plan.id = pg.stage_plan_id
            AND plan.stage_id = pg.stage_id AND plan.student_id = e.student_id)
          OR (cl.schedule_type <> 'PERSONALIZED' AND plan.class_id = cl.id)))
    GROUP BY st.id, st.name, cl.schedule_type
  `;
  const [counts, rows] = await Promise.all([
    database.$queryRaw<{ total: number }[]>(Prisma.sql`
      SELECT COUNT(*)::int AS total FROM (${pending}) affected
    `),
    database.$queryRaw<PlanningRow[]>(Prisma.sql`
      SELECT * FROM (${pending}) affected
      ORDER BY rank, title, id
      LIMIT ${take} OFFSET ${skip}
    `),
  ]);
  return {
    total: counts[0]?.total ?? 0,
    items: rows.map((row) =>
      linkItem({
        pending: row.rank === 1 ? { classId: row.id } : { stageId: row.id },
        id: row.rank === 1 ? row.id : `${row.id}:${row.title}`,
        title: row.title,
        detail: row.detail,
        href: row.href,
      }),
    ),
  };
}
