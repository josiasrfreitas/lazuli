import type { TransactionClient } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";
import { sql, type RawBuilder } from "kysely";

async function campaign(db: TransactionClient, now: Date): Promise<RawBuilder<void>> {
  const { rematricula } = await import("../agent-data/index.js");
  const today = saoPauloDateOnly(now);
  const source = rematricula.source({
    today,
    db: db.$kysely,
    request: { filters: [], groupBy: [] },
  });
  return sql`
    with target as (
      select id,name from "Semester" where deleted_at is null and start_date>${today}::date
      order by start_date,id limit 1
    ), campaign as materialized (
      select event.student_id,event.enrollment_ids,event.origin_end,event.situacao_rematricula
      from ${source} join target on target.id=event.id
    )
  `;
}

export async function pendingReenrollmentIds(db: TransactionClient, now: Date): Promise<string[]> {
  const result = await sql<{ student_id: string }>`
    ${await campaign(db, now)}
    select student_id from campaign where situacao_rematricula='Pendente'
  `.execute(db.$kysely);
  return result.rows.map((row) => row.student_id);
}

type Counts = { confirmed: number; pending: number; notContinuing: number; total: number };
type Group = Counts & { id: string | null; label: string };
type Summary = { semesterName: string | null; totals: Counts; byStage: Group[]; byClass: Group[] };
export async function reenrollment(db: TransactionClient, now: Date): Promise<Summary> {
  const { classAtDate } = await import("../agent-data/index.js");
  const school = classAtDate(sql<Date>`event.origin_end`, "campaign");
  const result = await sql<Group & { kind: string; semesterName: string | null }>`
    ${await campaign(db, now)},
    members as (
      select event.situacao_rematricula as status,school.stage_id,coalesce(stage.name,school.estagio,'Sem estágio') stage,
      c.id::text class_id,coalesce(c.portal_class_name,school.turma) class_name
      from campaign event join "Student" student on student.id=event.student_id
      cross join lateral (${school}) school left join "Class" c on c.id::text=school.turma
      left join "Stage" stage on stage.id::text=school.stage_id
    )
    select (select name from target) as "semesterName",
      case when grouping(stage)=0 then 'stage' when grouping(class_name)=0 then 'class' else 'total' end kind,
      coalesce(stage_id,class_id) id,coalesce(stage,class_name,'') label,
      count(*) filter(where status='Confirmou')::int confirmed,count(*) filter(where status='Pendente')::int pending,
      count(*) filter(where status='Não continua')::int "notContinuing",count(*)::int total
    from members group by grouping sets((),(stage_id,stage),(class_id,class_name)) order by label,id
  `.execute(db.$kysely);
  const { semesterName, confirmed, pending, notContinuing, total } = result.rows.find(
    (row) => row.kind === "total",
  )!;
  const groups = (kind: string): Group[] =>
    result.rows
      .filter((row) => row.kind === kind)
      .map(({ kind: _kind, semesterName: _semester, ...group }) => group);
  return {
    semesterName,
    totals: { confirmed, pending, notContinuing, total },
    byStage: groups("stage"),
    byClass: groups("class"),
  };
}
