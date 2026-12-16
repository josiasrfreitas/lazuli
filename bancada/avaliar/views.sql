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
select t.turma,t.docente,t.estagio,a.start_time inicio,a.end_time fim,a.schedule_slot_id slot,a.date dia,to_char(a.start_time,'HH24:MI') hora,a.id,a.attendance_confirmed_at confirmada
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
select i.id parcela,o.kind tipo,k.student_id aluno,coalesce(k.payer_id,o.payer_id) pagador,i.due_date dia,to_char(i.due_date,'YYYY-MM') mes,
greatest(0,i.amount_cents+coalesce((select sum(amount_cents) from "InstallmentAdjustment" j where j.installment_id=i.id and j.deleted_at is null),0)
-coalesce((select sum(a.amount_cents) from "PaymentAllocation" a join "PaymentEntry" p on p.id=a.payment_entry_id where a.installment_id=i.id and a.deleted_at is null and p.deleted_at is null),0))/100.0 saldo
from "Installment" i join "Order" o on o.id=i.order_id left join "Contract" k on k.id=o.contract_id where i.deleted_at is null and i.waived_at is null and o.deleted_at is null and o.cancelled_at is null;
create temp view caixa365 as select to_char(date,'YYYY-MM') mes,amount_cents/100.0 valor
from "PaymentEntry" where deleted_at is null and date<='2026-12-14';
create temp view presencas as
select e.student_id aluno,a.turma,a.dia,extract(isodow from a.dia)=2 terca,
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
create temp view pagamentos as select p.id,p.date dia,to_char(p.date,'YYYY-MM') mes,p.method meio,p.amount_cents/100.0 valor,(to_jsonb(p)->>'card_fee_cents')::numeric/100.0 taxa,p.payer_id pagador,b.name nome from "PaymentEntry" p join "Payer" b on b.id=p.payer_id where p.deleted_at is null and p.date<='2026-12-14';
create temp view contas as select s.name fornecedor,e."reasonText" motivo,e.competence competencia,i."dueDate" vence,i."amountCents"/100.0 valor,coalesce(r.pago,0) pago,r.dia,i."amountCents"/100.0-coalesce(r.pago,0) saldo
from "Expense" e join "Supplier" s on s.id=e."supplierId" join "PayableInstallment" i on i."expenseId"=e.id
left join lateral (select sum(a."amountCents")/100.0 pago,max(p."paidOn") dia from "SupplierPaymentAllocation" a join "SupplierPayment" p on p.id=a."paymentId" where a."installmentId"=i.id and p.deleted_at is null and a.deleted_at is null and p."paidOn"<='2026-12-14') r on true
where i.deleted_at is null and e.deleted_at is null;
create temp view fechamentos as select mes,entradas,n,round(entradas/n,2) ticket,saidas,entradas-saidas saldo from
(select mes,sum(valor) entradas,count(*) n,(select coalesce(sum(pago),0) from contas c where to_char(c.dia,'YYYY-MM')=p.mes and extract(day from c.dia)<=13) saidas from pagamentos p where mes in ('2026-11','2026-12') and extract(day from dia)<=13 group by mes) x;
create temp view dividas as select s.*,p.name nome,date '2026-12-14'-dia dias,case when dia<'2026-11-14' then '31+' when dia<'2026-12-07' then '8-30' else '1-7' end faixa from saldos s join "Payer" p on p.id=s.pagador where saldo>0 and dia<'2026-12-14' and tipo='TUITION';
create temp view maiores as select nome,sum(saldo) longo,max(dias) atraso from dividas where faixa='31+' group by pagador,nome order by longo desc,nome limit 5;
create temp view cobranca as select m.*,coalesce(sum(d.saldo),0) medio,m.longo+coalesce(sum(d.saldo),0) total from maiores m left join dividas d on m.nome=d.nome and d.faixa='8-30' group by m.nome,m.longo,m.atraso;
create temp view futuras as select c.id,c.portal_class_name turma,u.name docente,g.name estagio,h.weekday dia,to_char(h.start_time,'HH24:MI') inicio,to_char(h.end_time,'HH24:MI') fim,c.capacity capacidade,n matriculas,greatest(0,c.capacity-n) vagas
from "Class" c join "Semester" s on s.id=c.semester_id join "ClassScheduleSlot" h on h.class_id=c.id join "User" u on u.id=c.teacher_id left join "Stage" g on g.id=c.shared_stage_id cross join lateral(select count(*) n from "Enrollment" e where e.class_id=c.id and e.deleted_at is null and e.exit_date is null) x where s.name='2027.1' and c.deleted_at is null and h.deleted_at is null and c.status='ACTIVE';
create temp view sabado as select turma,docente,inicio,fim,capacidade,matriculas,vagas from futuras where dia='SATURDAY' and inicio<'12:00' and estagio='Essentials 1';
create temp view irmaos as select turma,docente,inicio,fim,dia,vagas from futuras where inicio>'17:00' and estagio='Magic Way - Yellow Book' and vagas>=2;
create temp view compromissos as
select a.turma,a.estagio,a.docente,a.dia,a.inicio,a.fim,'turma' tipo,a.confirmada is not null realizada from aulas a
union all select t.turma,t.estagio,u.name,p.date,p.start_time,p.end_time,p.purpose::text,p.status='ATTENDED' from "PedagogicalAppointment" p join "User" u on u.id=p.teacher_id left join "Enrollment" e on e.id=p.enrollment_id left join turmas t on t.id=e.class_id where p.deleted_at is null and p.status<>'CANCELLED';
create temp view horas as select *,round(extract(epoch from fim-inicio)/3600,3) duracao,case when inicio<'12:00' then 'manhã' when inicio<'18:00' then 'tarde' else 'noite' end turno from compromissos;
create temp view semana as select * from horas where dia between '2026-12-14' and '2026-12-20';
create temp view relogio as
with intervalos as (
 select *,tsrange(dia+inicio,dia+fim,'[)') faixa from horas
), agenda as (
 select *, range_agg(faixa) over(partition by docente,dia order by
   realizada desc,case tipo when 'turma' then 0 when 'MAKEUP' then 1 else 2 end,
   inicio,fim,turma rows between unbounded preceding and 1 preceding) antes from intervalos
)
select docente,dia,turma,turno,estagio,tipo,realizada,inicio,fim,duracao registrada,
 coalesce((select sum(extract(epoch from upper(f)-lower(f)))/3600 from unnest(tsmultirange(faixa)-coalesce(antes,'{}'::tsmultirange)) f),0) duracao
from agenda;
create temp view noites as select docente,tipo,sum(case when dia<'2026-12-14' then duracao else 0 end) anterior,sum(case when dia>='2026-12-14' then duracao else 0 end) atual,count(*) filter(where tipo='MAKEUP' and dia>='2026-12-14') registros_simultaneos from relogio where dia between '2026-12-07' and '2026-12-20' and turno='noite' group by 1,2;
create temp view quarta as select * from semana where docente='Renata Cavalcanti' and dia='2026-12-16' and fim>'15:00';
create temp view cobertura as select u.name docente,t.weekly_hours limite,q.turma,q.inicio,q.fim,q.duracao from "TeacherProfile" t join "User" u on u.id=t.user_id cross join quarta q where t.deleted_at is null and u.name<>q.docente and not exists(select 1 from semana w where w.docente=u.name and w.dia=q.dia and w.inicio<q.fim and w.fim>q.inicio);
create temp view provas as select s.id avaliacao,s.student_id aluno,g.competence habilidade,g.phase bloco,g.score nota,g.assessed_on dia from "StageAssessment" s join "AssessmentGrade" g on g.assessment_id=s.id where s.deleted_at is null and g.deleted_at is null and g.assessed_on between '2026-08-24' and '2026-12-14';
create temp view boletim as select avaliacao,aluno,habilidade,max(nota) filter(where bloco='BLOCK_ONE') primeira,max(nota) filter(where bloco='BLOCK_TWO') segunda,max(nota) filter(where bloco='RECOVERY') recuperacao from provas group by 1,2,3;
create temp view desempenho as select a.*,b.primeira,b.segunda,b.primeira-b.segunda queda,f.frequencia,x.baixa,x.completas from ativos a
left join lateral (select * from boletim b where a.aluno=b.aluno and b.habilidade='WRITTEN' order by segunda is not null desc, primeira is not null desc,avaliacao limit 1) b on true
left join lateral(select round(100*avg(presente),2) frequencia from presencas p where p.aluno=a.aluno) f on true
left join lateral(select bool_or(coalesce(recuperacao,(primeira+segunda)/2)<60) baixa,count((primeira+segunda)/2) completas from boletim where aluno=a.aluno) x on true;
create temp view pareadas as select d.*, (select avg(nota) from provas p where p.aluno=d.aluno and habilidade='WRITTEN' and bloco='BLOCK_ONE') alternativa from desempenho d where queda is not null;
create temp view quedas as select * from desempenho where estagio like 'Connect%' and frequencia>=75 and queda>0 order by queda desc,nome limit 5;
create temp view faltas as select s.full_name nome,a.turma,a.dia,p.id,p.enrollment_id vinculo,e.student_id aluno,extract(epoch from a.fim-a.inicio)/60 minutos,coalesce(sum(c.minutes) filter(where ag.status='ATTENDED'),0) repostos,coalesce(sum(c.minutes) filter(where ag.status='SCHEDULED'),0) marcados
from "Attendance" p join aulas a on a.id=p.class_session_id join "Enrollment" e on e.id=p.enrollment_id join "Student" s on s.id=e.student_id left join "MakeupCoverage" c on c.attendance_id=p.id and c.deleted_at is null left join "PedagogicalAppointment" ag on ag.id=c.appointment_id and ag.deleted_at is null where p.status='ABSENT' and a.confirmada is not null and p.deleted_at is null and a.dia<='2026-12-14' group by 1,2,3,4,5,6,7;
create temp view faltosos as select d.*,f.n,f.datas,f.pendentes from desempenho d join lateral(select count(*) n,string_agg(dia::text,', ' order by dia) datas,count(*) filter(where minutos>repostos) pendentes from faltas where vinculo=d.vinculo and dia>='2026-11-01') f on f.n>=3;
create temp view alteradas as select a.*,h.start_time anterior,u.name substituto from aulas a left join "ClassScheduleSlot" h on h.id=a.slot left join "ClassSubstitution" b on b.class_session_id=a.id and b.revoked_at is null and b.deleted_at is null left join "User" u on u.id=b.teacher_id where a.inicio<>h.start_time or b.id is not null;
