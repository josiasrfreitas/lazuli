import { Prisma, type TransactionClient } from "@lazuli/db";
import { ageBand } from "../../../src/dashboard/pedagogical-groups.js";

function stageAt(day: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`
    left join lateral (
      select (array_agg(stage_id))[1] stage_id from "PedagogicalProgress"
      where enrollment_id=e.id and deleted_at is null and start_date<=${day}
        and (end_date is null or end_date>${day}) having count(*)=1
    ) g on true
 `;
}

// One source id per grain. Delete first so a cancelled or vanished source leaves no residue.
export async function rebuild(tx: TransactionClient, id?: string): Promise<void> {
  const scope = id ? Prisma.sql`where id=${id}::uuid` : Prisma.empty;
  await tx.$executeRaw`delete from "FatoParcela" ${scope}`;
  await tx.$executeRaw`delete from "FatoChamada" ${scope}`;
  await tx.$executeRaw`
    insert into "FatoParcela"(id,dia,mes,aluno,turma,estagio,tipo,pagador,previsto,pago,ajuste,dispensada)
    with payments as (
      select a.installment_id,sum(a.amount_cents-coalesce(r.amount,0)) paid
      from "PaymentAllocation" a join "PaymentEntry" pe on pe.id=a.payment_entry_id
      left join (
        select l.payment_allocation_id,sum(l.amount_cents) amount
        from payment_reversal_allocations l join payment_reversals v on v.id=l.payment_reversal_id
        where l.deleted_at is null and v.deleted_at is null group by 1
      ) r on r.payment_allocation_id=a.id
      where a.deleted_at is null and pe.deleted_at is null group by 1
    ), adjustments as (
      select installment_id,sum(amount_cents) amount from "InstallmentAdjustment"
      where deleted_at is null group by 1
    )
    select i.id,i.due_date,date_trunc('month',i.due_date),st.id,e.class_id,g.stage_id,
      o.kind::text,y.id,i.amount_cents+coalesce(j.amount,0),coalesce(m.paid,0),
      coalesce(j.amount,0),i.waived_at is not null
    from (select * from "Installment" ${scope}) i join "Order" o on o.id=i.order_id
    left join "Contract" k on k.id=o.contract_id
    join "Payer" y on y.id=coalesce(k.payer_id,o.payer_id) and y.deleted_at is null
    left join "OrderBeneficiary" b on b.order_id=o.id and b.deleted_at is null
    left join "Student" st on st.id=coalesce(k.student_id,b.student_id) and st.deleted_at is null
    left join payments m on m.installment_id=i.id left join adjustments j on j.installment_id=i.id
    left join lateral (
      select (array_agg(n.id))[1] id,(array_agg(n.class_id))[1] class_id
      from "Enrollment" n join "Class" c on c.id=n.class_id and c.deleted_at is null
      where n.student_id=st.id and n.deleted_at is null and n.entry_date<=i.due_date
        and (n.exit_date is null or n.exit_date>i.due_date) and n.exit_reason is distinct from 'CORRECTION'
      having count(*)=1
    ) e on true
    ${stageAt(Prisma.sql`i.due_date`)}
    where i.deleted_at is null and o.deleted_at is null and o.cancelled_at is null`;
  await tx.$executeRaw`
    insert into "FatoChamada"(id,dia,mes,aluno,turma,estagio,tipo,pagador,presente,ausente,reposicao,semestre,valida,faixa)
    select a.id,s.date,date_trunc('month',s.date),st.id,c.id,g.stage_id,k.tipo,k.pagador,
      a.status='PRESENT',a.status='ABSENT',
      exists(select from "MakeupCoverage" mc join "PedagogicalAppointment" ap on ap.id=mc.appointment_id
        where mc.attendance_id=a.id and mc.deleted_at is null and ap.deleted_at is null and ap.status='ATTENDED'),
      p.id,s.date between greatest(p.start_date,e.entry_date) and p.end_date
        and (e.exit_date is null or e.exit_date>s.date) and e.exit_reason is distinct from 'CORRECTION',
      ${ageBand}
    from (select * from "Attendance" ${scope}) a join "ClassSession" s on s.id=a.class_session_id
    join "Class" c on c.id=s.class_id join "Semester" p on p.id=c.semester_id
    join "Enrollment" e on e.id=a.enrollment_id and e.class_id=c.id join "Student" st on st.id=e.student_id
    ${stageAt(Prisma.sql`s.date`)}
    left join lateral (
      select (array_agg(t.payer_id))[1] pagador,'TUITION' tipo from "Contract" t
      join "Payer" y on y.id=t.payer_id and y.deleted_at is null
      where t.student_id=st.id and t.deleted_at is null and t.starts_on<=s.date and t.ends_on>=s.date
        and (t.terminated_at is null or (t.terminated_at at time zone 'America/Sao_Paulo')::date>s.date)
      having count(*)=1
    ) k on true
    where c.deleted_at is null and s.deleted_at is null and a.deleted_at is null and e.deleted_at is null
      and st.deleted_at is null and s.status<>'CANCELLED' and s.attendance_confirmed_at is not null`;
}
