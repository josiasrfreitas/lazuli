create temp view historico as
select e.student_id aluno,s.full_name nome,e.class_id turma,e.entry_date entrada,e.exit_date saida,e.exit_reason motivo,h.name semestre,h.end_date fim
from "Enrollment" e join "Student" s on s.id=e.student_id join "Class" c on c.id=e.class_id join "Semester" h on h.id=c.semester_id
where e.deleted_at is null and c.deleted_at is null and s.deleted_at is null;
create temp view novos as select distinct aluno from historico h where semestre='2027.1' and saida is null and not exists(select from historico x where x.aluno=h.aluno and x.entrada<h.entrada);
create temp view perdidos as select distinct aluno from historico where semestre='2026.1' and (saida is null or saida>fim) except select aluno from ativos;
create temp view fila365 as select c.id,c.full_name nome,c.birth_date nascimento,c.student_id aluno,c.enrollment_id matricula,c.source origem,c.status,c.created_at::date entrada,c.allocation_pending_at::date fila,g.name estagio
from "AdmissionCandidate" c left join "Stage" g on g.id=c.stage_id where c.deleted_at is null;
create temp view visitas365 as select f.*,v.date dia,v.kind tipo,v.status situacao,u.name docente from fila365 f join "EntryVisit" v on v.candidate_id=f.id left join "User" u on u.id=v.teacher_id where v.deleted_at is null;
create temp view novembro365 as select distinct id,nome,nascimento,estagio from visitas365 where dia between '2026-11-01' and '2026-11-30' and situacao='ATTENDED' and matricula is null;
create temp view testes365 as select * from visitas365 where tipo='PLACEMENT' and situacao='ATTENDED';
create temp view cobertas as select f.*,exists(select from "MakeupCoverage" c join "PedagogicalAppointment" a on a.id=c.appointment_id where c.attendance_id=f.id and a.deleted_at is null and a.scheduled_at<'2026-12-15 03:00Z') agendada
from faltas f where dia between '2026-11-01' and '2026-11-30';
create temp view cobertura365 as select aluno,nome,count(*) faltas,count(*) filter(where repostos>0) feitas,count(*) filter(where repostos=0) restantes from cobertas group by aluno,nome;
create temp view matriz365 as select v.*,case when not exists(select from grade where grade.id=v.id) then 'sem horário' when exists(select from grade where grade.id=v.id and dia='SATURDAY') then 'sábado' else 'sem sábado' end sab,capacidade-matriculas saldo from vagas v;
create temp view fotos365 as select aluno,nome,array_agg(turma order by turma) filter(where entrada<='2026-10-31' and (saida is null or saida>'2026-10-31')) outubro,array_agg(turma order by turma) filter(where entrada<='2026-11-30' and (saida is null or saida>'2026-11-30')) novembro,bool_or(motivo='TRANSFERRED' and saida between '2026-11-01' and '2026-11-30') troca from historico where semestre='2026.2' group by 1,2;
create temp view acordos365 as select s.*,p.name nome,a.new_due_date vencimento from "InstallmentAgreement" a join saldos s on s.parcela=a.installment_id join "Payer" p on p.id=s.pagador where a.effective_date between '2026-08-24' and '2026-12-14';
create temp view semana365 as select s.*,o.contract_id contrato,s.saldo+coalesce((select sum(a.amount_cents)/100.0 from "PaymentAllocation" a join pagamentos p on p.id=a.payment_entry_id where a.installment_id=s.parcela and a.deleted_at is null and p.dia='2026-12-14'),0) domingo,k.starts_on inicio
from saldos s join "Installment" i on i.id=s.parcela join "Order" o on o.id=i.order_id left join "Contract" k on k.id=o.contract_id where s.dia between '2026-12-07' and '2026-12-13';
create temp view livros365 as select m.name livro,m.stage_code estagio,o.id pedido,s.parcela,s.saldo,s.dia,o.payer_id pagador from "MaterialOrder" m join "Order" o on o.id=m.order_id join "Installment" i on i.order_id=o.id join saldos s on s.parcela=i.id where o.start_date>='2027-01-01';
