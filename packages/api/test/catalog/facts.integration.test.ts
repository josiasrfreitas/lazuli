import assert from "node:assert/strict";
import { after, it } from "node:test";
import { createCatalogClientForRequest } from "@lazuli/api";
import { db } from "@lazuli/db";
import { staff } from "../support/catalog-probes.js";
import {
  cleanDashboardDatabase,
  ensureDashboardUsers,
  seedDashboardCatalog,
  seedClass,
  seedSession,
  TEACHER,
  TEST_PREFIX,
} from "../support/dashboard-test-support.js";
import {
  INSTALLMENTS_PREFIX,
  allocateInstallment,
  cleanInstallmentsTestData,
  createInstallmentOrder,
} from "../support/finance-installments-test-support.js";
import { evaluate } from "../support/facts/compiler.js";
import { questions } from "../support/facts/questions.js";
import { conversation } from "../support/facts/private.js";
import { rebuild } from "../support/facts/rebuild.js";

const today = "2020-03-15";
const now = new Date(today + "T12:00:00Z");
const catalog = createCatalogClientForRequest({ db, staffUser: staff("ADMIN"), now });
async function fixed(
  key: string,
  input = {},
): Promise<readonly import("../../src/catalog/definition.js").Row[]> {
  const result = await catalog.run(key, input);
  assert.equal(result.status, "ok", JSON.stringify(result));
  return result.rows;
}
async function cleanup(): Promise<void> {
  await db.$executeRaw`delete from "FatoChamada"`;
  await db.$executeRaw`delete from "FatoParcela"`;
  await db.$executeRaw`delete from "Attendance" where enrollment_id in (select enrollment.id from "Enrollment" enrollment join "Class" c on c.id=enrollment.class_id where c.internal_code like ${TEST_PREFIX + "%"})`;
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`delete from "PedagogicalProgress" where enrollment_id in (select enrollment.id from "Enrollment" enrollment join "Class" c on c.id=enrollment.class_id where c.internal_code like ${TEST_PREFIX + "%"})`;
    await tx.$executeRaw`delete from "Enrollment" where class_id in (select id from "Class" where internal_code like ${TEST_PREFIX + "%"})`;
    await tx.$executeRaw`delete from "Contract" where student_id in (select id from "Student" where full_name like ${INSTALLMENTS_PREFIX + "%"})`;
  });
  await cleanDashboardDatabase();
  await cleanInstallmentsTestData();
}
void after(async () => {
  await cleanup();
  await db.$disconnect();
});
const run = (input: object, date = today): ReturnType<typeof evaluate> =>
  db.$transaction((tx) => evaluate(tx, { rawInput: input, today: date }));
const overdue = {
  dimension: "total",
  expressions: [
    { fn: "sum", field: "parcela.saldo" },
    { fn: "count_distinct", field: "parcela.pagador" },
    { fn: "count", field: "parcela.previsto" },
  ],
  overdue: true,
};
async function seed(): Promise<{
  orders: Awaited<ReturnType<typeof createInstallmentOrder>>[];
  classId: string;
  stageId: string;
  semesterId: string;
}> {
  await cleanup();
  await ensureDashboardUsers();
  const ids = await seedDashboardCatalog();
  await db.period.update({
    where: { id: ids.semesterId },
    data: { startDate: new Date("2020-01-01"), endDate: new Date("2020-06-30") },
  });
  const classId = await seedClass({ ...ids, teacherId: TEACHER.id, code: "Fatos" });
  const sessions = [];
  for (const date of ["2020-01-10", "2020-02-10", "2020-02-11"])
    sessions.push(await seedSession({ classId, date, attendanceConfirmedAt: now }));
  const orders = [];
  for (let indexValue = 0; indexValue < 5; indexValue++) {
    const order = await createInstallmentOrder({ installmentCount: 2, dueDate: "2020-01-10" });
    await db.installment.update({
      where: { id: order.installmentIds[1]! },
      data: { dueDate: new Date("2020-02-10") },
    });
    const enrollment = await db.enrollment.create({
      data: {
        studentId: order.studentIds[0]!,
        classId,
        entryDate: new Date("2020-01-01"),
        progressRecords: { create: { stageId: ids.stageId, startDate: new Date("2020-01-01") } },
      },
    });
    for (const classSessionId of sessions)
      await db.attendance.create({
        data: {
          classSessionId,
          enrollmentId: enrollment.id,
          status: indexValue ? "PRESENT" : "ABSENT",
        },
      });
    orders.push(order);
  }
  await allocateInstallment({
    payerId: orders[0]!.payerId,
    installmentId: orders[0]!.installmentIds[0]!,
    amounts: [2500],
  });
  await db.$transaction((tx) => rebuild(tx));
  return { classId, orders, ...ids };
}
void it("reconciles parcelas_vencidas, saldo_vencido, posicao_recebiveis and receita_mensal", async () => {
  const { orders } = await seed();
  const result = await run(overdue);
  const paid = await run({
    dimension: "total",
    expressions: [{ fn: "sum", field: "parcela.pago" }],
  });
  assert.deepEqual(paid.rows[0]?.values, [2500]);
  assert.deepEqual(result.rows[0]?.values, [97500, 5, 10]);
  const rows = await fixed("parcelas_vencidas");
  const [balance] = await fixed("saldo_vencido");
  const [position] = await fixed("posicao_recebiveis");
  assert.equal(rows.length, 10);
  assert.equal(
    rows.reduce((amount, entry) => amount + Number(entry.saldo), 0),
    975,
  );
  assert.equal(balance?.saldo, 975);
  assert.equal(balance?.pagadores, 5);
  assert.equal(position?.vencido, 975);
  const months = await fixed("receita_mensal", { period: { from: "2020-01", to: "2020-02" } });
  const monthly = await run({
    dimension: "mes",
    expressions: [questions[0].request.expressions[0], overdue.expressions[0]],
  });
  assert.deepEqual(
    monthly.rows.map((entry) => [entry.key?.slice(0, 7), ...entry.values]),
    months.map((month) => [month.mes, Number(month.previsto) * 100, Number(month.em_aberto) * 100]),
  );
  const onDueDate = await run(overdue, "2020-01-10");
  assert.equal(onDueDate.rows.length, 0);
  const fivePayers = await run({ ...overdue, period: { from: "2020-01-01", to: "2020-01-31" } });
  assert.deepEqual(fivePayers.model, [{ group: "total", values: [47500, 5, 5] }]);
  const id = orders[1]!.installmentIds[0]!;
  await db.installment.update({ where: { id }, data: { waivedAt: now, waivedReason: "teste" } });
  await db.$transaction((tx) => rebuild(tx, id));
  const afterWaiver = await run(overdue);
  assert.deepEqual(afterWaiver.rows[0]?.values, [87500, 5, 9]);
  const fourPayers = await run({ ...overdue, period: { from: "2020-01-01", to: "2020-01-31" } });
  assert.deepEqual(fourPayers.model, []);
});
void it("reconciles frequencia_turma and frequencia_semanal", async () => {
  const { semesterId } = await seed();
  const weekly =
    await db.$queryRaw`select c.portal_class_name turma,date_trunc('week',dia)::date::text semana,sum(presente::int)::int presencas,count(*)::int marcacoes from "FatoChamada" join "Class" c on c.id=turma where dia between '2020-01-01' and ${today}::date group by 1,2 order by 2`;
  assert.deepEqual(weekly, await fixed("frequencia_turma", { filters: { ano: "2020" } }));
  const age =
    await db.$queryRaw`select faixa faixa_etaria,date_trunc('week',dia)::date::text semana,sum(presente::int)::int presencas,count(*)::int marcacoes from "FatoChamada" where valida and semestre=${semesterId}::uuid and dia<=${today}::date group by 1,2 order by 2`;
  assert.deepEqual(age, await fixed("frequencia_semanal"));
});
for (const parent of ["order", "payer"] as const)
  void it("keeps the known deleted " + parent + " difference", async () => {
    await cleanup();
    const order = await createInstallmentOrder({ dueDate: "2020-01-10" });
    const data = { deletedAt: now };
    await (parent === "order"
      ? db.order.update({ where: { id: order.orderId }, data })
      : db.payer.update({ where: { id: order.payerId }, data }));
    await db.$transaction((tx) => rebuild(tx));
    const derived = await run(overdue);
    assert.deepEqual(derived.rows, []);
    const balance = await fixed("saldo_vencido");
    assert.equal(balance[0]?.saldo, 0);
    const listed = await fixed("parcelas_vencidas");
    assert.deepEqual(
      listed.map((entry) => entry.saldo),
      [100],
    );
    const snapshot = await fixed("posicao_recebiveis");
    assert.equal(snapshot[0]?.vencido, 100);
  });
void it("answers six questions without multiplying ten installments by fifteen marks", async () => {
  const { orders, classId } = await seed();
  const expected = [[[100000]], [[20000]], [[100000, 0.8]], [[17500, 0]], [[0.8]], [[null], [0]]];
  for (const [indexValue, example] of questions.entries()) {
    const answer = await run(example.request);
    assert.deepEqual(
      answer.rows.map((entry) => entry.values),
      expected[indexValue],
      example.question,
    );
    assert.equal(answer.formulas.length, example.request.expressions.length);
    assert.equal(JSON.stringify(answer), JSON.stringify(await run(example.request)));
    if (indexValue === 2)
      assert.deepEqual(answer.model, [{ group: "grupo 1", values: [100000, 0.8] }]);
    if (indexValue !== 3) continue;
    assert.deepEqual(answer.model, []);
    const local = conversation();
    const details = await db.$queryRaw<
      { aluno: string; turma: string; dia: string; faixa: string; valores: number[] }[]
    >`
 select aluno,turma,dia::text,faixa,array[presente::int,ausente::int] valores from "FatoChamada" where aluno=${answer.rows[0]!.key}::uuid
 union all select aluno,turma,dia::text,'Idade não informada',array[previsto,pago] from "FatoParcela" where aluno=${answer.rows[0]!.key}::uuid`;
    const projected = details.map((detail) => local.project(detail));
    assert.equal(projected.length, 5);
    assert.equal(new Set(projected.map((detail) => detail.pessoa)).size, 1);
    assert.equal(new Set(projected.map((detail) => detail.turma)).size, 1);
    const row = answer.rows[0]!;
    const person = local.project({
      aluno: row.key,
      turma: classId,
      dia: today,
      faixa: "Idade não informada",
      valores: row.values,
    });
    assert.equal(person.pessoa, projected[0]?.pessoa);
    assert.equal(local.reverse.get(person.pessoa), orders[0]!.studentIds[0]);
    assert.deepEqual(person.valores, [17500, 0]);
  }
});
if (globalThis.process.env.FACT_VOLUME === "1")
  void it("measures synthetic volume", async (context) => {
    const { measure } = await import("../support/facts/volume.js");
    await seed();
    for (const [amount, months, paid] of [
      [50, 2, 1],
      [5000, 12, 8],
    ] as const) {
      context.diagnostic(
        await db.$transaction((tx) => measure(tx, { size: amount, months, marks: 3, paid }), {
          timeout: 120000,
        }),
      );
    }
  });

void it("dimensões conformadas na data, lacuna e ambiguidade", async () => {
  const { orders, classId, stageId } = await seed();
  const first = orders[0]!;
  const aluno = first.studentIds[0]!;
  const data = {
    studentId: aluno,
    payerId: first.payerId,
    startsOn: new Date("2020-01-10"),
    endsOn: new Date("2020-01-31"),
  };
  await db.contract.create({ data });
  await db.$transaction((tx) => rebuild(tx));
  const expected = {
    aluno,
    turma: classId,
    estagio: stageId,
    tipo: "TUITION",
    pagador: first.payerId,
    mes: "2020-01-01",
  };
  const dims = (): Promise<object> =>
    db.$queryRaw`select aluno,turma,estagio,tipo,pagador,mes::text from "FatoParcela" where aluno=${aluno}::uuid and dia='2020-01-10' union all select aluno,turma,estagio,tipo,pagador,mes::text from "FatoChamada" where aluno=${aluno}::uuid and dia='2020-01-10'`;
  assert.deepEqual(await dims(), [expected, expected]);
  await db.contract.create({ data });
  await db.$transaction((tx) => rebuild(tx));
  assert.deepEqual(await dims(), [expected, { ...expected, tipo: null, pagador: null }]);
  assert.deepEqual(
    await db.$queryRaw`select distinct pagador,tipo from "FatoChamada" where mes='2020-02-01'`,
    [{ pagador: null, tipo: null }],
  );
});
void it("checks units and evaluates the operator families and generated requests", async () => {
  const { matrix } = await import("../support/facts/registry.js");
  await seed();
  for (const row of matrix())
    if (row.request) {
      const generated = await run(row.request);
      assert.ok(generated.rows.length > 0);
    }
  const left = questions[0].request.expressions[0];
  const people = questions[1].request.expressions[0].right;
  const ratio = { fn: "div", left, right: left };
  const calc = (...expressions: object[]): ReturnType<typeof evaluate> =>
    run({ dimension: "mes", expressions });
  for (const invalid of [
    { fn: "add", left, right: people },
    { fn: "sum", field: "chamada.frequencia" },
    { fn: "log", arg: left },
  ]) {
    await assert.rejects(calc(invalid), /incompatível/u);
  }
  const ticket = await run(questions[1].request);
  assert.match(ticket.formulas[0]!, /centavos\/pessoa/u);
  const stats = await calc(...["min", "max", "stddev"].map((fn) => ({ ...left, fn })), {
    ...left,
    fn: "percentile",
    quantile: 0.9,
  });
  assert.deepEqual(stats.rows[0]?.values, [10000, 10000, 0, 10000]);
  const math = await calc(
    { fn: "log", arg: ratio },
    { fn: "add", left, right: left },
    { fn: "sub", left, right: left },
    { fn: "mul", left, right: ratio },
  );
  assert.deepEqual(math.rows[0]?.values, [0, 100000, 0, 50000]);
  const windows = await calc({ fn: "moving_avg", arg: left }, { fn: "share", arg: left });
  assert.deepEqual(windows.rows[1]?.values, [50000, 0.5]);
});
