with fornecedor as (
  insert into "Supplier" (name) values ('Papelaria de Teste 365') returning id
), despesas as (
  insert into "Expense" ("supplierId","reasonText",competence,"amountCents","createdById")
  select f.id,x.motivo,x.mes,x.centavos,u.id
  from fornecedor f cross join "User" u cross join (values
    ('Papel',date '2026-11-01',35000),
    ('Papel',date '2026-12-01',10500),
    ('Tinta',date '2026-12-01',9000)
  ) x(motivo,mes,centavos) where u.role='SYSTEM_ADMIN'
  returning id,competence,"amountCents"
)
insert into "PayableInstallment" ("expenseId","amountCents","dueDate")
select id,"amountCents",competence+19 from despesas;

insert into "StudentHealthPending" (id,updated_at,student_id,score,opened_at,evaluated_at)
select gen_random_uuid(),'2026-12-14 12:00Z',id,55,'2026-12-11 12:00Z','2026-12-14 12:00Z'
from "Student" where deleted_at is null and status='ACTIVE'
order by full_name collate "C" limit 3;

with fornecedor as (
  insert into "Supplier" (name) values ('Gráfica Exemplo') returning id
), despesas as (
  insert into "Expense" ("supplierId","reasonText",competence,"amountCents","createdById")
  select f.id,x.motivo,x.mes,x.centavos,u.id
  from fornecedor f cross join "User" u cross join (values
    ('Apostilas',date '2026-11-01',240000),
    ('Apostilas',date '2026-12-01',275000),
    ('Livros',date '2026-12-01',340000)
  ) x(motivo,mes,centavos) where u.role='SYSTEM_ADMIN'
  returning id,competence,"amountCents"
)
insert into "PayableInstallment" ("expenseId","amountCents","dueDate")
select id,"amountCents",competence+case when "amountCents"=340000 then 17 else 8 end from despesas;

with pagos as (
 insert into "SupplierPayment" ("supplierId","paidOn",method,"createdById")
 select "supplierId",competence+8,'PIX',"createdById" from "Expense" where "reasonText"='Apostilas' returning id,"paidOn","supplierId"
)
insert into "SupplierPaymentAllocation" ("paymentId","installmentId","amountCents")
select p.id,i.id,i."amountCents" from pagos p join "PayableInstallment" i on i."dueDate"=p."paidOn"
join "Expense" e on e.id=i."expenseId" and e."supplierId"=p."supplierId";

with novas as (
 insert into "Class" (id,updated_at,internal_code,teacher_id,schedule_type,format,shared_stage_id,semester_id,year,capacity,portal_class_name,status)
 select gen_random_uuid(),now(),x.codigo,u.id,'REGULAR','IN_PERSON',g.id,h.id,2027,x.vagas,x.codigo,'ACTIVE'
 from (values ('E1-SAB-09:00','Beatriz Albuquerque',2,'Essentials 1'),('E1-SAB-10:30','Lucas Monteiro',6,'Essentials 1'),
 ('MWY-SEG-18:00','Juliana Prado',6,'Magic Way - Yellow Book'),('MWY-QUI-19:00','Rafael Mendes',4,'Magic Way - Yellow Book')) x(codigo,docente,vagas,nivel)
 join "User" u on u.name=x.docente join "Stage" g on g.name=x.nivel join "Semester" h on h.name='2027.1'
 returning id,internal_code
)
insert into "ClassScheduleSlot" (id,updated_at,class_id,weekday,start_time,end_time)
select gen_random_uuid(),now(),id,(case when internal_code like '%-SAB-%' then 'SATURDAY' when internal_code like '%-SEG-%' then 'MONDAY' else 'THURSDAY' end)::"Weekday",right(internal_code,5)::time,right(internal_code,5)::time+interval '1 hour' from novas;
