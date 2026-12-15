-- Apenas para o cenário de 14/12/2026, sem estornos, saídas efetivadas e com uma recusa.
create temp view vinculos as
select e.student_id, e.id matricula, e.entry_date, e.exit_date, c.id class_id,
       c.portal_class_name turma, u.name professor, st.internal_code estagio, t.name trilha,
       p.stage_id, p.stage_plan_id, c.schedule_type, st.track_id, st.sequence
from "Enrollment" e join "Class" c on c.id=e.class_id
join "Semester" h on h.id=c.semester_id
join "User" u on u.id=c.teacher_id
left join "PedagogicalProgress" p on p.enrollment_id=e.id and p.deleted_at is null
  and date '2026-12-14' >= p.start_date and (p.end_date is null or p.end_date>'2026-12-14')
left join "Stage" st on st.id=p.stage_id left join "Track" t on t.id=st.track_id
where e.deleted_at is null and c.deleted_at is null and h.name='2026.2';

create temp view alunos as
select s.id, case count(v.matricula) when 0 then 'Sem turma' else 'Em turma' end situacao_turma,
       case count(*) when 1 then coalesce(min(estagio),'Sem estágio') else 'Sem estágio' end estagio,
       case count(*) when 1 then coalesce(min(trilha),'Sem trilha') else 'Sem trilha' end trilha,
       case when exists(select from "Contract" k where k.student_id=s.id and k.deleted_at is null)
            then 'Com contrato' else 'Sem contrato' end contrato
from "Student" s left join vinculos v on v.student_id=s.id and v.entry_date<='2026-12-14'
where s.deleted_at is null and s.status='ACTIVE' group by s.id;

create temp view fila as
select case format when 'IN_PERSON' then 'Presencial' when 'ONLINE' then 'Online' else 'Não informado' end formato,
       case when schedule_type is null then 'Horário não informado' when schedule_type='PERSONALIZED'
         then 'Aguardando turma personalizada' else 'Aguardando turma regular' end situacao
from "AdmissionCandidate" where deleted_at is null and status='WAITING' and allocation_pending_at is not null;

create temp view parcelas as
with ajustes as (
  select installment_id, sum(amount_cents) valor from "InstallmentAdjustment"
  where deleted_at is null group by 1
), baixas as (
  select a.installment_id, sum(a.amount_cents) valor from "PaymentAllocation" a
  join "PaymentEntry" e on e.id=a.payment_entry_id where a.deleted_at is null and e.deleted_at is null group by 1
)
select i.order_id,o.contract_id,k.student_id, coalesce(k.payer_id,o.payer_id) pagador,
       i.due_date dia, to_char(i.due_date,'YYYY-MM') mes, o.kind tipo_cobranca,
       (i.amount_cents+coalesce(j.valor,0))/100.0 previsto, coalesce(b.valor,0)/100.0 pago,
       greatest(i.amount_cents+coalesce(j.valor,0)-coalesce(b.valor,0),0)/100.0 saldo
from "Installment" i join "Order" o on o.id=i.order_id left join "Contract" k on k.id=o.contract_id
left join ajustes j on j.installment_id=i.id left join baixas b on b.installment_id=i.id
where i.deleted_at is null and i.waived_at is null and o.deleted_at is null and o.cancelled_at is null;

create temp view cobrancas as
select p.*,coalesce(v.turma,'Sem turma') turma,coalesce(v.professor,'Sem turma') professor
from parcelas p left join vinculos v on p.student_id=v.student_id and v.entry_date<=p.dia
and p.dia between '2026-08-24' and '2027-02-08';

create temp view chamadas as
select date_trunc('week',s.date)::date::text semana, to_char(s.date,'YYYY-MM') mes, v.turma, v.professor, (a.status='PRESENT')::int presenca
from "Attendance" a join "ClassSession" s on s.id=a.class_session_id
join vinculos v on v.matricula=a.enrollment_id and s.class_id=v.class_id
where s.attendance_confirmed_at is not null and s.status<>'CANCELLED' and s.date<='2026-12-14'
and a.deleted_at is null and s.deleted_at is null;

create temp view pendencias as
with itens as (
  select 'Aulas sem registro' grupo, u.name docente_responsavel, date '2026-12-14'-s.date dias,
         14 critico,7 alerta
  from "ClassSession" s join "Class" c on s.class_id=c.id join "User" u on u.id=coalesce(s.usual_teacher_id,c.teacher_id)
  where s.deleted_at is null and s.status<>'CANCELLED' and s.date+s.end_time<timestamp '2026-12-11 12:00'
  and not exists(select from "ClassSessionRecord" r where r.class_session_id=s.id)
  union all
  select 'Parcelas em atraso',null,date '2026-12-14'-min(dia),90,30 from parcelas
  where saldo>0 and dia<'2026-12-14' and contract_id is not null group by contract_id
  union all
  select 'Interessados aguardando turma',null,0,90,30 from fila
)
select *,case when dias>=critico then 'Crítica' when dias>=alerta then 'Atenção'
              when dias>0 then 'Informativa' else 'Tranquila' end urgencia,
       case when dias<=7 then '0–7' when dias<=30 then '8–30' when dias<=90 then '31–90' else '91+' end idade_faixa
from itens;

create temp view renovacoes as
select v.*, '2026.2→2027.1' campanha,
  case when exists(select from "SemesterPlacement" p join "Semester" h on h.id=p.semester_id
    where h.name='2027.1' and p.student_id=v.student_id and p.deleted_at is null
      and p.published_at<'2026-12-15 03:00Z') then 'Confirmou'
    when exists(select from "SemesterPlacement" p join "Semester" h on h.id=p.semester_id
      where h.name='2027.1' and p.student_id=v.student_id and p.deleted_at is null
      and p.declined_at<'2026-12-15 03:00Z') then 'Não continua'
    else 'Pendente' end situacao_rematricula
from vinculos v where v.entry_date<='2027-02-08';

create temp view livros as
with destinos as (
 select v.*,pl.planned_end_on,sp.stage_id destino,coalesce(sp.stage_id,(
   select id from "Stage" where track_id=v.track_id and sequence>v.sequence and deleted_at is null
   order by sequence limit 1)) proximo
 from vinculos v join alunos a on a.id=v.student_id
 left join "SemesterPlacement" sp on sp.source_enrollment_id=v.matricula and sp.deleted_at is null and sp.declined_at is null
   and sp.semester_id=(select id from "Semester" where name='2027.1')
 left join "StagePlan" pl on pl.stage_id=v.stage_id and pl.deleted_at is null and
   case when v.schedule_type='PERSONALIZED' then pl.id=v.stage_plan_id else pl.class_id=v.class_id end
 where v.entry_date<='2026-12-14' and v.stage_id is not null
)
select d.*, '2026.2' semestre,case when destino=stage_id then 'Repete estágio' when proximo is null then 'Fim da trilha'
 when exists(select from parcelas p join "MaterialOrder" m on m.order_id=p.order_id
   left join "MaterialOrderItem" i on i.order_id=m.order_id
   where p.student_id=d.student_id and p.pago>0 and d.proximo in (m.stage_id,i.stage_id)) then 'Comprado'
 when planned_end_on is null then 'Sem plano' when planned_end_on>'2027-02-12' then 'Mais tarde'
 else 'Pendente' end situacao_material
from destinos d;

create temp view financeiro as
select p.*, coalesce(v.turma,'Sem turma') turma,
       coalesce(v.professor,'Sem turma (sem professor)') professor,
       coalesce(st.internal_code,'Sem estágio') estagio,
       case when v.matricula is null or s.birth_date is null then 'Idade não informada'
            when s.birth_date>'2014-08-24' then 'Até 11 anos'
            when s.birth_date>'2008-08-24' then '12 a 17 anos' else '18 anos ou mais' end faixa_etaria
from parcelas p left join "OrderBeneficiary" b on b.order_id=p.order_id and b.deleted_at is null
left join "Student" s on s.id=coalesce(p.student_id,b.student_id)
left join vinculos v on v.student_id=s.id and v.entry_date<=p.dia and p.dia between '2026-08-24' and '2027-02-08'
left join "PedagogicalProgress" g on g.enrollment_id=v.matricula and g.deleted_at is null
  and p.dia>=g.start_date and (g.end_date is null or p.dia<g.end_date)
left join "Stage" st on st.id=g.stage_id;

create temp view caixa as
select m.name metodo, x.dia, to_char(x.dia,'YYYY-MM') mes, x.valor/100.0 valor
from "PaymentEntry" e join payment_methods m on m.code=e.method
cross join lateral (
  select e.date dia,e.amount_cents valor
  union all
  select case when r.kind='CANCELLATION' then e.date else r.occurred_on end,-r.amount_cents
  from payment_reversals r where r.payment_entry_id=e.id and r.deleted_at is null
) x where e.deleted_at is null and x.dia<='2026-12-14';
