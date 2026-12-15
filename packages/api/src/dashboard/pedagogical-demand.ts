import { allocationQueue } from "../admissions/queue.js";
import { saoPauloDateOnly } from "@lazuli/domain";
import { z } from "@lazuli/validators";
import { adminProcedure } from "../trpc/init.js";

export const pedagogicalDemand = adminProcedure
  .input(z.object({ periodId: z.string().uuid().optional() }))
  .query(async ({ ctx, input }) => {
    const today = saoPauloDateOnly(ctx.now ?? new Date());
    const rows = await ctx.db.$queryRaw<
      {
        id: string;
        label: string;
        waiting: number;
        unspecified: number;
        waitingPpt: number;
        ppt: number;
      }[]
    >`
    WITH counts AS (
      SELECT a.stage_id,count(*) FILTER(WHERE queue='regular')::int AS waiting,
        count(*) FILTER(WHERE queue='unspecified')::int AS unspecified,
        count(*) FILTER(WHERE queue='ppt')::int AS waiting_ppt,0 AS ppt
      FROM (${allocationQueue}) a
      GROUP BY a.stage_id
      UNION ALL
      SELECT progress.stage_id,0,0,0,count(DISTINCT e.student_id)::int
      FROM "Enrollment" e
      JOIN "Class" c ON c.id=e.class_id AND c.deleted_at IS NULL AND c.schedule_type='PERSONALIZED'
      JOIN "Semester" p ON p.id=c.semester_id AND p.deleted_at IS NULL
      LEFT JOIN "PedagogicalProgress" progress ON progress.enrollment_id=e.id AND progress.deleted_at IS NULL
        AND progress.start_date<=e.entry_date AND (progress.end_date IS NULL OR progress.end_date>e.entry_date)
      WHERE p.id=${input.periodId ?? null}::uuid AND e.deleted_at IS NULL AND e.exit_reason IS DISTINCT FROM 'CORRECTION'
        AND e.entry_date BETWEEN p.start_date AND least(p.end_date,${today}::date)
      GROUP BY progress.stage_id
    ) SELECT coalesce(s.id::text,'unknown') AS id,coalesce(s.name,'Sem estágio definido') AS label,
      sum(waiting)::int AS waiting,sum(unspecified)::int AS unspecified,sum(waiting_ppt)::int AS "waitingPpt",sum(ppt)::int AS ppt
      FROM counts LEFT JOIN "Stage" s ON s.id=counts.stage_id GROUP BY s.id,s.name
      HAVING sum(waiting)+sum(unspecified)+sum(waiting_ppt)+sum(ppt)>0 ORDER BY sum(waiting) DESC,label`;
    const next = await ctx.db.$queryRaw<
      { semesterId: string; semesterName: string; id: string; label: string; seats: number }[]
    >`
    WITH target AS (
      SELECT id,name,start_date,end_date FROM "Semester"
      WHERE deleted_at IS NULL AND start_date>${today}::date ORDER BY start_date,id LIMIT 1
    ), supply AS (
      SELECT c.shared_stage_id AS stage_id, greatest(0,c.capacity-count(DISTINCT e.student_id)) AS seats
      FROM target p JOIN "Class" c ON c.semester_id=p.id AND c.deleted_at IS NULL
      LEFT JOIN "Enrollment" e ON e.class_id=c.id AND e.deleted_at IS NULL AND e.entry_date<=p.end_date
        AND e.exit_reason IS DISTINCT FROM 'CORRECTION' AND (e.exit_date IS NULL OR e.exit_date>p.start_date)
      WHERE c.status='ACTIVE' AND c.schedule_type<>'PERSONALIZED'
      GROUP BY c.id
    )
    SELECT p.id AS "semesterId",p.name AS "semesterName",coalesce(s.id::text,'unknown') AS id,
      coalesce(s.name,'Sem estágio definido') AS label,sum(x.seats)::int AS seats
    FROM target p CROSS JOIN supply x LEFT JOIN "Stage" s ON s.id=x.stage_id
    GROUP BY p.id,p.name,s.id,s.name ORDER BY label,id`;
    return { today, rows, next };
  });
