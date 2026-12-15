import { sql } from "kysely";

export const noClass = "Sem turma";
export const multipleClasses = "Várias turmas";
const noClassTeacher = "Sem turma (sem professor)";
const noTeacher = "Sem professor";
const multipleTeachers = "Vários professores";
const multipleSemesters = "Vários semestres";
const multipleFormats = "Vários formatos";
const noSchedule = "Sem horário";
const multipleSchedules = "Vários horários";
export const noStage = "Sem estágio";
export const multipleStages = "Vários estágios";
export const noTrack = "Sem trilha";
const multipleTracks = "Várias trilhas";
const noPayer = "Sem pagador";
const multiplePayers = "Vários pagadores";

export const residualLabels = new Map<string, readonly string[]>([
  ["turma", [noClass, multipleClasses]],
  ["professor", [noClassTeacher, noTeacher, multipleTeachers]],
  ["semestre_turma", [noClass, multipleSemesters]],
  ["formato_turma", [noClass, multipleFormats]],
  ["horario_turma", [noClass, noSchedule, multipleSchedules]],
  ["estagio_turma", [noClass, noStage, multipleStages]],
  ["trilha_turma", [noClass, noTrack, multipleTracks]],
  ["pagador_contrato", [noPayer, multiplePayers]],
  ["estagio", [noStage, multipleStages]],
  ["trilha", [noTrack]],
]);

// Resolve before aggregation. One row per event even if a student has several enrollments.
// Responsibility follows usualTeacherOn (dated assignments, not lesson substitutions).
export function joinClassAttributes(
  ids: ReturnType<typeof sql>,
  day: ReturnType<typeof sql>,
): ReturnType<typeof sql> {
  return sql`
    cross join lateral (
      select case when count(*)=0 then ${sql.lit(noClassTeacher)}
        when count(distinct coalesce(u.id::text,''))>1 then ${sql.lit(multipleTeachers)}
        else coalesce(min(u.name),${sql.lit(noTeacher)}) end professor,
        case when count(distinct coalesce(u.id::text,''))=1 then coalesce(min(u.id::text),'') else '' end professor_id,
        case when count(*)=0 then ${sql.lit(noClass)}
          when count(distinct p.id)>1 then ${sql.lit(multipleSemesters)}
          else min(p.name) end semestre,
        case when count(*)=0 then ${sql.lit(noClass)}
          when count(distinct c.format)>1 then ${sql.lit(multipleFormats)}
          else min(case when c.format='ONLINE' then 'On-line' else 'Presencial' end) end formato,
        case when count(*)=0 then ${sql.lit(noClass)}
          when count(distinct coalesce(slots.label,''))>1 then ${sql.lit(multipleSchedules)}
          else coalesce(min(slots.label),${sql.lit(noSchedule)}) end horario,
        case when count(*)=0 then ${sql.lit(noClass)}
          when count(distinct coalesce(st.id::text,''))>1 then ${sql.lit(multipleStages)}
          else coalesce(min(st.internal_code),${sql.lit(noStage)}) end estagio,
        case when count(*)=0 then ${sql.lit(noClass)}
          when count(distinct coalesce(t.id::text,''))>1 then ${sql.lit(multipleTracks)}
          else coalesce(min(t.name),${sql.lit(noTrack)}) end trilha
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
      select case count(distinct p.id) when 0 then ${sql.lit(noPayer)} when 1 then min(p.name) else ${sql.lit(multiplePayers)} end label,
        case when count(distinct p.id)=1 then min(p.id::text) else '' end id
      from "Contract" k join "Payer" p on p.id=k.payer_id and p.deleted_at is null
      where k.student_id=event.student_id and k.deleted_at is null
        and k.starts_on<=${day} and k.ends_on>=${day}
        and (k.terminated_at is null or (k.terminated_at at time zone 'America/Sao_Paulo')::date>${day})
     ) contract_payer
  `;
}
