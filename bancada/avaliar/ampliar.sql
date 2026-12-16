insert into "Semester"(id,updated_at,name,start_date,end_date)
values(gen_random_uuid(),now(),'2026.1','2026-02-02','2026-07-10'),
(gen_random_uuid(),now(),'2025.2','2025-08-11','2025-12-20');

insert into "Class" (id,updated_at,internal_code,teacher_id,schedule_type,format,shared_stage_id,semester_id,year,capacity,portal_class_name,status)
select gen_random_uuid(),now(),'HIST-'||s.name,u.id,'REGULAR','IN_PERSON',g.id,s.id,extract(year from s.start_date),20,'HIST-'||s.name,'ACTIVE'
from "Semester" s cross join "User" u cross join "Stage" g
where s.name in ('2026.1','2025.2') and g.name='Essentials 1' and u.name='Lucas Monteiro';

insert into "ClassScheduleSlot" (id,updated_at,class_id,weekday,start_time,end_time)
select gen_random_uuid(),now(),id,'SATURDAY','09:00','10:30' from "Class" where internal_code like 'HIST-%';

with amostra as (
 select id,row_number() over(order by full_name,id) pos from "Student" where status='INACTIVE' and deleted_at is null
), atual as (
 select distinct student_id id from "Enrollment" where deleted_at is null order by 1 limit 5
), historico as (
 select id,pos from amostra union all select id,11 from atual
)
insert into "Enrollment"(id,updated_at,student_id,class_id,entry_date,exit_date,exit_reason)
select gen_random_uuid(),now(),h.id,c.id,s.start_date,
case when h.pos<4 and s.name='2025.2' then date '2025-11-15' else s.end_date+1 end,
case when h.pos<4 and s.name='2025.2' then 'DROPPED'::"EnrollmentExitReason" else 'COMPLETED'::"EnrollmentExitReason" end
from historico h cross join "Class" c join "Semester" s on s.id=c.semester_id where c.internal_code like 'HIST-%';

insert into "Enrollment"(id,updated_at,student_id,class_id,entry_date,exit_date,exit_reason)
select gen_random_uuid(),now(),s.id,c.id,'2026-08-24',date '2026-11-03'+row_number() over(order by s.full_name,s.id)::int,'DROPPED'
from "Student" s cross join "Class" c where s.status='INACTIVE' and c.portal_class_name='E1-SEG/QUA-16:00'
and s.deleted_at is null order by s.full_name,s.id limit 6;

insert into "EnrollmentAction"(id,updated_at,enrollment_id,kind,status,effective_date,recorded_by_id,exit_reason,justification)
select gen_random_uuid(),now(),e.id,'EXIT','APPLIED',e.exit_date,u.id,e.exit_reason,'Conflito de horário'
from "Enrollment" e cross join "User" u where e.exit_reason='DROPPED' and u.role='SYSTEM_ADMIN';

with candidatos as (
 select id,row_number() over(order by full_name,id) pos from "AdmissionCandidate" where status='WAITING' and deleted_at is null
)
update "AdmissionCandidate" a set created_at=date '2026-09-25'+(c.pos*2)::int,stage_id=coalesce(a.stage_id,(select id from "Stage" where name='Essentials 1'))
from candidatos c where c.id=a.id and c.pos<=18 and a.allocation_pending_at is null;

with candidatos as (
 select id,row_number() over(order by full_name,id) pos from "AdmissionCandidate" where status='WAITING' and created_at<'2026-11-01' and deleted_at is null
)
insert into "EntryVisit"(id,updated_at,recorded_by_id,candidate_id,kind,status,date,start_time,end_time,format,teacher_id)
select gen_random_uuid(),now(),u.id,c.id,case when v.n=0 then 'INTRODUCTION' else 'PLACEMENT' end::"EntryVisitKind",
'ATTENDED',date '2026-10-03'+(c.pos*3)::int+v.n,'09:00','09:30','IN_PERSON',t.id
from candidatos c cross join "User" u cross join "User" t cross join (values(0),(1)) v(n)
where u.role='SYSTEM_ADMIN' and t.name='Camila Duarte' and (v.n=0 or c.pos%2=0);

insert into "LeadContact"(id,updated_at,candidate_id,recorded_by_id,contacted_on,summary)
select gen_random_uuid(),now(),a.id,u.id,'2026-12-11','Retorno por telefone'
from "AdmissionCandidate" a cross join "User" u where u.role='SYSTEM_ADMIN' and a.status='WAITING' and a.allocation_pending_at is not null order by a.full_name limit 2;

insert into "InstallmentAgreement"(id,command_id,command_fingerprint,actor_id,actor_name,installment_id,reason,effective_date,previous_due_date,new_due_date,previous_balance_cents,previous_charges_cents,reduction_cents)
select gen_random_uuid(),gen_random_uuid(),i.id::text,u.id,u.name,i.id,'Novo vencimento','2026-10-29','2026-10-15',i.due_date,i.amount_cents,0,0
from "Installment" i join "Order" o on o.id=i.order_id cross join "User" u
where u.role='SYSTEM_ADMIN' and o.kind='TUITION' and i.deleted_at is null and i.due_date between '2026-11-01' and '2026-11-30'
and not exists(select from "PaymentAllocation" a where a.installment_id=i.id and a.deleted_at is null)
order by i.due_date,i.id limit 6;
