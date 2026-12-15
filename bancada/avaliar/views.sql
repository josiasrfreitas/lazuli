create temp view turmas as
select c.id,c.portal_class_name turma,c.capacity capacidade,u.name docente,g.name estagio
from "Class" c join "Semester" s on s.id=c.semester_id
left join "User" u on u.id=c.teacher_id left join "Stage" g on g.id=c.shared_stage_id
where s.name='2026.2' and c.deleted_at is null and c.status='ACTIVE';
create temp view grade as
select t.*,h.weekday dia,to_char(h.start_time,'HH24:MI') hora
from turmas t join "ClassScheduleSlot" h on h.class_id=t.id where h.deleted_at is null;
create temp view ativos as
select t.*,e.student_id aluno,s.full_name nome,s.birth_date nascimento,e.id vinculo
from turmas t join "Enrollment" e on e.class_id=t.id join "Student" s on s.id=e.student_id
where e.deleted_at is null and s.deleted_at is null and e.entry_date<='2026-12-14'
and (e.exit_date is null or e.exit_date>'2026-12-14');
create temp view vagas as
select t.*,n matriculas,greatest(0,capacidade-n) livres from turmas t
cross join lateral (select count(*) n from ativos a where a.id=t.id) x;
create temp view aulas as
select t.turma,t.docente,a.date dia,to_char(a.start_time,'HH24:MI') hora,a.id,a.attendance_confirmed_at confirmada
from "ClassSession" a join turmas t on t.id=a.class_id
where a.deleted_at is null and a.cancelled_at is null;
create temp view fechados as select date dia,to_char(date,'YYYY-MM') mes from "SchoolClosedDay" where deleted_at is null;
create temp view contratos as
select s.full_name nome,to_char(k.ends_on,'YYYY-MM') mes from "Contract" k
join "Student" s on s.id=k.student_id where k.deleted_at is null and k.terminated_at is null;
create temp view espera as
select a.source origem,coalesce(s.name,'Sem estágio') estagio from "AdmissionCandidate" a
left join "Stage" s on s.id=a.stage_id where a.deleted_at is null and a.status='WAITING' and a.allocation_pending_at is not null;
create temp view saldos as
select coalesce(k.payer_id,o.payer_id) pagador,i.due_date dia,to_char(i.due_date,'YYYY-MM') mes,
greatest(0,i.amount_cents+coalesce((select sum(amount_cents) from "InstallmentAdjustment" j where j.installment_id=i.id and j.deleted_at is null),0)
-coalesce((select sum(a.amount_cents) from "PaymentAllocation" a join "PaymentEntry" p on p.id=a.payment_entry_id where a.installment_id=i.id and a.deleted_at is null and p.deleted_at is null),0))/100.0 saldo
from "Installment" i join "Order" o on o.id=i.order_id left join "Contract" k on k.id=o.contract_id where i.deleted_at is null and i.waived_at is null and o.deleted_at is null and o.cancelled_at is null;
create temp view caixa365 as select to_char(date,'YYYY-MM') mes,amount_cents/100.0 valor
from "PaymentEntry" where deleted_at is null and date<='2026-12-14';
create temp view presencas as
select a.turma,a.dia,extract(isodow from a.dia)=2 terca,
case when s.birth_date>date '2008-12-14' then 'Menor' else 'Adulto' end faixa,
(p.status='PRESENT')::int presente
from "Attendance" p join aulas a on a.id=p.class_session_id join "Enrollment" e on e.id=p.enrollment_id
join "Student" s on s.id=e.student_id where p.deleted_at is null and a.confirmada is not null and a.dia<='2026-12-14';
create temp view novembro as select * from presencas where dia between '2026-11-01' and '2026-11-30';
create temp view propostas as select p.*,s.full_name nome from "SemesterPlacement" p
join "Semester" h on h.id=p.semester_id join "Student" s on s.id=p.student_id
where p.deleted_at is null and h.name='2027.1' and p.mode<>'ENTRY';
create temp view reposicoes as select s.full_name nome,m.attended_at presenca,m.cancelled_at cancelamento
from "Makeup" m join "Enrollment" e on e.id=m.origin_enrollment_id join "Student" s on s.id=e.student_id where m.deleted_at is null;
create temp view notas as select score nota from "AssessmentGrade" where deleted_at is null and assessed_on<='2026-12-14';
create temp view risco as select s.full_name nome from "StudentHealthPending" h join "Student" s on s.id=h.student_id
where h.deleted_at is null and h.opened_at is not null and h.score is not null and s.status='ACTIVE' and s.deleted_at is null
and (h.recovered_at is null or h.recovered_at>'2026-12-07 15:00Z');
create temp view gastos as select to_char(competence,'YYYY-MM') mes,"reasonText" motivo,"amountCents"/100.0 valor from "Expense" where deleted_at is null;
create temp view noite as select dia,turma,livres from vagas join grade using(id,turma) where hora='19:00';
create temp view ausencias as select s.full_name nome,a.dia,a.turma from aulas a join "Attendance" p on p.class_session_id=a.id join "Enrollment" e on e.id=p.enrollment_id join "Student" s on s.id=e.student_id where a.confirmada is not null and p.status='ABSENT' and p.deleted_at is null;
create temp view devedores as select p.name nome,sum(saldo) valor from saldos join "Payer" p on p.id=pagador where saldo>0 and dia<'2026-12-14' group by p.id;
create temp view renovacao as select a.*,p.published_at publicada,p.declined_at recusada from ativos a left join (select p.* from "SemesterPlacement" p join "Semester" s on s.id=p.semester_id where s.name='2027.1' and p.deleted_at is null) p on p.student_id=a.aluno;
