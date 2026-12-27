import { lastDay } from "../period.js";
import { sql, type AliasedExpression } from "kysely";
import type { Event, FactScope } from "./types.js";
import { campaignWindow, measure, terms } from "../definitions.js";
import { renewalDimensions } from "../dimensions.js";

/** Published knowing there was no contract (`f`), and none reaching the entry was registered since. */
const awaitsContract = sql`(
  coalesce(f.published_evidence->>'contractStatus','')='MISSING' and not exists (
    select from "Contract" k where k.student_id=f.student_id and k.deleted_at is null
      and k.terminated_at is null and k.ends_on>=coalesce(f.effective_date,p.start_date)
  )
)`;

// Build the campaign from active memberships, independently of proposals.
function semesterRenewals({ today, request }: FactScope): AliasedExpression<Event, "event"> {
  const cut = request.period
    ? sql`least(${today}::date,${lastDay(request.period.to)})`
    : sql`${today}::date`;
  return sql<Event>`
    (
    with periods as (
      select id, name, start_date, row_number() over calendar semester_number,
        lag(id) over calendar origin_id, lag(name) over calendar origin_name,
        lag(end_date) over calendar origin_end
      from "Semester" where deleted_at is null
      window calendar as (order by start_date,id)
    ), cohort as (
      select p.id, e.student_id, array_agg(e.id) enrollment_ids,
        bool_or(e.exit_reason='DROPPED' and e.exit_date<=${cut} or exists (
          select from "EnrollmentAction" a where a.enrollment_id=e.id
            and a.deleted_at is null and a.kind='EXIT' and a.status='SCHEDULED'
            and a.exit_reason='DROPPED' and (a.created_at at time zone 'America/Sao_Paulo')::date<=${cut}
        )) departing
      from periods p join "Class" c on c.semester_id=p.origin_id and c.deleted_at is null
      join "Enrollment" e on e.class_id=c.id and e.deleted_at is null
      join "Student" s on s.id=e.student_id and s.deleted_at is null
      where e.entry_date<=p.origin_end and (e.exit_date is null or e.exit_date>p.origin_end)
        and e.exit_reason is distinct from 'CORRECTION'
        and not exists (select from "EnrollmentAction" a where a.enrollment_id=e.id
          and a.deleted_at is null and a.status='SCHEDULED' and a.kind in ('EXIT','PAUSE')
          and a.effective_date<=p.origin_end)
      group by p.id,e.student_id
    )
    select cohort.*, null::uuid enrollment_id, p.start_date as day,p.origin_end,p.semester_number,
      p.name semestre_alvo,p.origin_name||'→'||p.name campanha, proposal.estagio_destino, proposal.destination_id, proposal.has_proposal, proposal.confirmed_on, proposal.declined_on,
      least(outcome.renewed_on,proposal.confirmed_on) renewed_on,
      case when outcome.renewed_on is not null or proposal.confirmed_on is not null then 'Confirmou'
        when proposal.declined_on is not null or cohort.departing then 'Não continua' else 'Pendente' end situacao_rematricula,
      case when exists (select from "Contract" k where k.student_id=cohort.student_id
        and k.deleted_at is null and k.ends_on between p.origin_end-${campaignWindow.beforeEnd}::int
          and p.start_date+${campaignWindow.afterStart}::int) then 'Sim' else 'Não' end contrato_vence_na_virada
    from cohort join periods p on p.id=cohort.id
    cross join lateral (
      select count(*)>0 has_proposal, case when count(distinct st.id)=1 then min(st.id::text) end destination_id,
        case when count(distinct st.id)>1 then 'Vários estágios'
          else coalesce(min(st.internal_code),'Sem estágio') end estagio_destino,
        min((f.published_at at time zone 'America/Sao_Paulo')::date)
          filter(where (f.published_at at time zone 'America/Sao_Paulo')::date<=${cut}
            and not ${awaitsContract}) confirmed_on,
        min((f.declined_at at time zone 'America/Sao_Paulo')::date)
          filter(where (f.declined_at at time zone 'America/Sao_Paulo')::date<=${cut}) declined_on
      from "SemesterPlacement" f left join "Stage" st on st.id=f.stage_id and st.deleted_at is null
      where f.student_id=cohort.student_id and f.semester_id=p.id and f.deleted_at is null
    ) proposal cross join lateral (
      select min(e.entry_date) renewed_on from "Enrollment" e
      join "Class" c on c.id=e.class_id and c.deleted_at is null
      where e.student_id=cohort.student_id and c.semester_id=cohort.id
        and e.deleted_at is null and e.entry_date<=${cut} and e.exit_reason is distinct from 'CORRECTION'
        and not exists (select from "SemesterPlacement" f where f.enrollment_id=e.id
          and f.deleted_at is null and ${awaitsContract})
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
      "Alunos elegíveis na campanha semestral",
      "people",
      "count_distinct",
      terms.Rematrícula.description,
      "São os alunos ativos no fim do semestre anterior à campanha. Cada um conta uma vez, mesmo sem proposta ou contrato.",
      sql<number>`count(distinct event.student_id)::int`,
      terms.Rematrícula.status,
    ]),
  ],
} as const;
