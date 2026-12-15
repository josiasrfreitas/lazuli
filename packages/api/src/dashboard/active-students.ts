import type { TransactionClient } from "@lazuli/db";
import { sql } from "kysely";
import { homePeriod } from "./home-insights.js";

type Point = { month: string; active: number | null };
/** Distinct pupils enrolled at the cutoff. Recess is outside the school calendar. */
export async function activeStudents(
  db: TransactionClient,
  now: Date,
): Promise<{ through: string; closed: Point[]; current: Point }> {
  const { months, through, month } = homePeriod(now, { seriesMonths: 12 });
  const from = months[0]!;
  const { matricula } = await import("../agent-data/index.js");
  const source = matricula.source({
    db: db.$kysely,
    today: through,
    request: { period: { from, to: month }, filters: [], groupBy: ["mes"] },
  });
  const result = await sql<Point>`
    with cuts as (
      select least((d+interval '1 month - 1 day')::date,${through}::date) AS day
      from generate_series(${from + "-01"}::timestamp,${through}::timestamp,interval '1 month') d
    ), members as (
      select event.day,event.student_id from ${source}
      join "Student" s on s.id=event.student_id and s.deleted_at is null
      join "Enrollment" e on e.id=event.enrollment_id and e.exit_reason is distinct from 'CORRECTION'
      join "Class" c on c.id=e.class_id and c.deleted_at is null
      join "Semester" p on p.id=c.semester_id and p.deleted_at is null and event.day between p.start_date and p.end_date
    )
    select to_char(cuts.day,'YYYY-MM') as month,
      case when exists(select from "Semester" p where p.deleted_at is null and cuts.day between p.start_date and p.end_date)
      then count(distinct members.student_id)::int end active
    from cuts left join members on members.day=cuts.day group by cuts.day order by cuts.day
  `.execute(db.$kysely);
  return { through, closed: result.rows.slice(0, -1), current: result.rows.at(-1)! };
}
