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
