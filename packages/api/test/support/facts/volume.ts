import { Prisma, type TransactionClient } from "@lazuli/db";
import { evaluate } from "./compiler.js";
import { questions } from "./questions.js";
import { rebuild } from "./rebuild.js";

// Temporary copies retain the actual column types and indexes. No persistent fixture writes.
export async function measure(
  tx: TransactionClient,
  { size, months, marks, paid }: { size: number; months: number; marks: number; paid: number },
): Promise<string> {
  for (const name of [
    "Student",
    "Payer",
    "Order",
    "OrderBeneficiary",
    "Installment",
    "PaymentEntry",
    "PaymentAllocation",
    "Enrollment",
    "PedagogicalProgress",
    "Attendance",
    "ClassSession",
    "Class",
    "Semester",
    "FatoParcela",
    "FatoChamada",
  ]) {
    const table = Prisma.raw('"' + name + '"');
    await tx.$executeRaw`create temporary table ${table} (like public.${table} including all) on commit drop`;
  }
  await tx.$executeRaw`create temp table sample on commit drop as select i,gen_random_uuid() person,gen_random_uuid() payer,gen_random_uuid() ord,gen_random_uuid() enrollment from generate_series(1,${size}::int) i`;
  await tx.$executeRaw`insert into "Student"(id,updated_at,full_name) select person,now(),'Teste' from sample`;
  await tx.$executeRaw`insert into "Payer"(id,updated_at,name) select payer,now(),'Teste' from sample`;
  await tx.$executeRaw`insert into "Order"(id,payer_id,updated_at,kind,principal_amount_cents,start_date,due_day)
 select ord,payer,now(),'TUITION',10000*${months},'2020-01-01',10 from sample`;
  await tx.$executeRaw`insert into "OrderBeneficiary"(id,updated_at,order_id,student_id) select gen_random_uuid(),now(),ord,person from sample`;
  await tx.$executeRaw`insert into "Installment"(id,updated_at,order_id,amount_cents,due_date,sequence_number)
 select gen_random_uuid(),now(),ord,10000,date '2020-01-10'+interval '1 month'*(m-1),m from sample cross join generate_series(1,${months}::int) m`;
  await tx.$executeRaw`insert into "PaymentEntry"(id,updated_at,payer_id,date,amount_cents,method)
 select d.id,now(),payer,d.due_date,10000,'PIX' from sample join "Installment" d on d.order_id=ord where sequence_number<=${paid}`;
  await tx.$executeRaw`insert into "PaymentAllocation"(id,updated_at,payment_entry_id,installment_id,amount_cents)
 select gen_random_uuid(),now(),id,id,amount_cents from "PaymentEntry"`;
  await tx.$executeRaw`insert into "Semester" select * from public."Semester"`;
  await tx.$executeRaw`insert into "Class" select * from public."Class"`;
  await tx.$executeRaw`insert into "ClassSession" select * from public."ClassSession"`;
  await tx.$executeRaw`insert into "Enrollment"(id,updated_at,student_id,class_id,entry_date)
 select enrollment,now(),person,(select id from "Class" limit 1),'2020-01-01' from sample`;
  await tx.$executeRaw`insert into "Attendance"(id,updated_at,enrollment_id,class_session_id,status)
 select gen_random_uuid(),now(),enrollment,s.id,(case when i%5=0 then 'ABSENT' else 'PRESENT' end)::"AttendanceStatus"
 from sample cross join (select id from "ClassSession" limit ${marks}) s`;
  await tx.$executeRaw`analyze sample`;
  await tx.$executeRaw`analyze "Installment","Enrollment","Order","OrderBeneficiary","PaymentAllocation","Attendance"`;
  const start = performance.now();
  await rebuild(tx);
  const elapsed = performance.now() - start;
  await tx.$executeRaw`analyze "FatoParcela","FatoChamada"`;
  const sizes =
    await tx.$queryRaw`select pg_total_relation_size('"FatoParcela"')::int parcela,pg_total_relation_size('"FatoChamada"')::int chamada,(select count(*)::int from "FatoParcela") parcelas,(select count(*)::int from "FatoChamada") chamadas`;
  const timings = [];
  for (const question of questions) {
    const runs = [];
    for (let trial = 0; trial < 5; trial++) {
      const before = performance.now();
      await evaluate(tx, { rawInput: question.request, today: "2021-01-01" });
      runs.push(performance.now() - before);
    }
    timings.push(runs.toSorted((left, right) => left - right)[2]);
  }
  return JSON.stringify({ elapsed, sizes, timings });
}
