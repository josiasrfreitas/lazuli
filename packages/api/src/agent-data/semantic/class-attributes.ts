import { sql } from "kysely";

// Resolve before aggregation. One row per event even if a student has several enrollments.
// Responsibility follows usualTeacherOn (dated assignments, not lesson substitutions).
export function joinClassAttributes(
  ids: ReturnType<typeof sql>,
  day: ReturnType<typeof sql>,
): ReturnType<typeof sql> {
  return sql`
    cross join lateral (
      select case when count(*)=0 then 'Sem turma (sem professor)'
        when count(distinct coalesce(u.id::text,''))>1 then 'Vários professores'
        else coalesce(min(u.name),'Sem professor') end professor,
        case when count(distinct coalesce(u.id::text,''))=1 then coalesce(min(u.id::text),'') else '' end professor_id,
        case when count(*)=0 then 'Sem turma'
          when count(distinct p.id)>1 then 'Vários semestres'
          else min(p.name) end semestre,
        case when count(*)=0 then 'Sem turma'
          when count(distinct c.format)>1 then 'Vários formatos'
          else min(case when c.format='ONLINE' then 'On-line' else 'Presencial' end) end formato,
        case when count(*)=0 then 'Sem turma'
          when count(distinct coalesce(slots.label,''))>1 then 'Vários horários'
          else coalesce(min(slots.label),'Sem horário') end horario,
        case when count(*)=0 then 'Sem turma'
          when count(distinct coalesce(st.id::text,''))>1 then 'Vários estágios'
          else coalesce(min(st.internal_code),'Sem estágio') end estagio,
        case when count(*)=0 then 'Sem turma'
          when count(distinct coalesce(t.id::text,''))>1 then 'Várias trilhas'
          else coalesce(min(t.name),'Sem trilha') end trilha
      from "Class" c join "Semester" p on p.id=c.semester_id
      left join "Stage" st on st.id=c.shared_stage_id
      left join "Track" t on t.id=st.track_id
      left join lateral (select a.teacher_id from "ClassTeacherAssignment" a where a.class_id=c.id
        and a.superseded_at is null and a.deleted_at is null and a.effective_date<=${day}
        order by a.effective_date desc limit 1) assignment on true
      left join "TeacherProfile" profile on profile.user_id=coalesce(assignment.teacher_id,c.teacher_id)
      left join "User" u on u.id=coalesce(assignment.teacher_id,c.teacher_id)
        and (profile.departure_date is null or profile.departure_date>${day})
      left join lateral (select string_agg(case s.weekday when 'MONDAY' then 'SEG' when 'TUESDAY' then 'TER'
        when 'WEDNESDAY' then 'QUA' when 'THURSDAY' then 'QUI' when 'FRIDAY' then 'SEX'
        when 'SATURDAY' then 'SAB' else 'DOM' end || '-' || to_char(s.start_time,'HH24:MI'), ' + ' order by s.weekday,s.start_time) label
        from "ClassScheduleSlot" s where s.class_id=c.id and s.deleted_at is null) slots on true
      where c.id=any(${ids}) and c.deleted_at is null
     ) attributes
  `;
}

export function contractPayer(day: ReturnType<typeof sql>): ReturnType<typeof sql> {
  return sql`
    cross join lateral (
      select case count(distinct p.id) when 0 then 'Sem pagador' when 1 then min(p.name) else 'Vários pagadores' end label,
        case when count(distinct p.id)=1 then min(p.id::text) else '' end id
      from "Contract" k join "Payer" p on p.id=k.payer_id and p.deleted_at is null
      where k.student_id=event.student_id and k.deleted_at is null
        and k.starts_on<=${day} and k.ends_on>=${day}
        and (k.terminated_at is null or (k.terminated_at at time zone 'America/Sao_Paulo')::date>${day})
     ) contract_payer
  `;
}
