import { sql, type AliasedExpression } from "kysely";
import type { Event, FactScope } from "./types.js";
import { measure, terms } from "../definitions.js";
import { renewalDimensions } from "../dimensions.js";

// Semester version of schoolRetention. A transfer never creates another eligible person.
function semesterRenewals({ today, request }: FactScope): AliasedExpression<Event, "event"> {
  const cut = request.period
    ? sql`least(${today}::date,(${request.period.to + "-01"}::date + interval '1 month - 1 day')::date)`
    : sql`${today}::date`;
  return sql<Event>`
    (
    with cohort as (
      select f.student_id, target.id, target.name semestre_alvo, target.start_date as day,
        origin.end_date origin_end,
        case when count(distinct e.id)=1 then min(e.id::text)::uuid end enrollment_id,
        case when count(distinct st.id)>1 then 'Vários estágios'
          else coalesce(min(st.internal_code),'Sem estágio') end estagio_destino,
        bool_and(f.declined_at is not null and
          (f.declined_at at time zone 'America/Sao_Paulo')::date <= ${cut}) declined
      from "SemesterPlacement" f
      join "Semester" target on target.id=f.semester_id and target.deleted_at is null
      join lateral (select id,end_date from "Semester"
        where deleted_at is null and start_date<target.start_date
        order by start_date desc,id limit 1) origin on true
      join "Enrollment" e on e.id=f.source_enrollment_id and e.deleted_at is null
      join "Class" c on c.id=e.class_id and c.deleted_at is null and c.semester_id=origin.id
      left join "Stage" st on st.id=f.stage_id and st.deleted_at is null
      where f.deleted_at is null
      group by f.student_id,target.id,origin.end_date
    )
    select cohort.*, outcome.renewed_on,
      (select count(*) from "Semester" period where period.deleted_at is null and period.start_date <= cohort.day) semester_number,
      case when outcome.renewed_on is not null then 'Renovou'
        when declined then 'Não renovou' else 'Pendente' end situacao_rematricula
    from cohort cross join lateral (
      select min(e.entry_date) renewed_on from "Enrollment" e
      join "Class" c on c.id=e.class_id and c.deleted_at is null
      where e.student_id=cohort.student_id and c.semester_id=cohort.id
        and e.deleted_at is null and e.entry_date<=${cut} and e.exit_reason is distinct from 'CORRECTION'
    ) outcome
    )
  `.as("event");
}
export const rematricula = {
  name: "rematricula",
  source: semesterRenewals,
  dimensions: renewalDimensions,
  measures: [
    measure("rematricula.alunos", [
      "administrative",
      "Alunos elegíveis",
      "people",
      "count_distinct",
      terms["Rematrícula pedagógica"].description,
      sql<number>`count(distinct event.student_id)::int`,
    ]),
  ],
} as const;
