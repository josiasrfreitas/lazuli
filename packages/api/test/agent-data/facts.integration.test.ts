import { historyMessages } from "../../src/chat/history.js";
import assert from "node:assert/strict";
import { after, it } from "node:test";
import {
  runDataset,
  type JsonValue,
  type CatalogResult,
  createCatalogClientForRequest,
} from "@lazuli/api";
import { db } from "@lazuli/db";
import { projectFacts, readFacts, validateFacts } from "../../src/agent-data/index.js";
import {
  chatRequest,
  datasetStep,
  textStep,
  memoryChatStore,
  memoryResponder,
  scriptedChatModel,
} from "../support/chat-test-support.js";
import { staff } from "../support/catalog-probes.js";
import {
  caller,
  cleanDashboardDatabase,
  ensureDashboardUsers,
  seedDashboardCatalog,
  seedClass,
  seedSession,
  OTHER_TEACHER,
  TEACHER,
  TEST_PREFIX,
} from "../support/dashboard-test-support.js";
import {
  allocateInstallment,
  cleanInstallmentsTestData,
  createInstallmentOrder,
} from "../support/finance-installments-test-support.js";
import { readAdminDashboardMetrics } from "../../src/dashboard/data.js";
import { snapshotQuestions, questions, overdue } from "../support/facts/questions.js";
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
  await db.$executeRaw`delete from "Attendance" where enrollment_id in (select enrollment.id from "Enrollment" enrollment join "Class" c on c.id=enrollment.class_id where c.internal_code like ${TEST_PREFIX + "%"})`;
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`delete from "PedagogicalProgress" where enrollment_id in (select enrollment.id from "Enrollment" enrollment join "Class" c on c.id=enrollment.class_id where c.internal_code like ${TEST_PREFIX + "%"})`;
    await tx.$executeRaw`delete from "Enrollment" where class_id in (select id from "Class" where internal_code like ${TEST_PREFIX + "%"})`;
  });
  await cleanDashboardDatabase();
  await cleanInstallmentsTestData();
}
void after(async () => {
  await cleanup();
  await db.$disconnect();
});
const period = { from: "2020-01", to: "2020-02" };
async function run(
  input: JsonValue,
  clock = now,
): Promise<Extract<CatalogResult, { status: "ok" }>> {
  const session = { db, client: "chat", staffUser: staff("ADMIN"), now: clock } as const;
  const result = await runDataset(session, input);
  assert.equal(result.status, "ok");
  return result;
}
const debt = {
  dataset: "recebiveis",
  groupBy: [],
  filters: [overdue],
  measures: ["parcela.saldo", "parcela.parcelas", "parcela.pagadores"],
};
async function seed(size = 5): Promise<{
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
  for (let indexValue = 0; indexValue < size; indexValue++) {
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
  return { classId, orders, ...ids };
}
// The fixed items cover the whole school, so compare the change caused by our rows.
async function overdueTotals(): Promise<{
  amount: number;
  count: number;
  payers: number;
  listed: number;
  listedAmount: number;
  balance: number;
  overduePayers: number;
  position: number;
  recent: number;
}> {
  const { rows } = await run(debt);
  const listed = await fixed("parcelas_vencidas", { limit: 5000 });
  const [balance] = await fixed("saldo_vencido");
  const [position] = await fixed("posicao_recebiveis");
  return {
    amount: Number(rows[0]!["parcela.saldo"]),
    count: Number(rows[0]!["parcela.parcelas"]),
    payers: Number(rows[0]!["parcela.pagadores"]),
    listed: listed.length,
    listedAmount: listed.reduce((sum, row) => sum + Number(row.saldo), 0),
    balance: Number(balance?.saldo),
    overduePayers: Number(balance?.pagadores),
    position: Number(position?.vencido),
    recent: Number(position?.dias_1_7),
  };
}

async function comparePosition(): Promise<void> {
  const [snapshot] = await fixed("posicao_recebiveis");
  const positionBands = await run({ ...debt, groupBy: ["faixa_posicao"] });
  for (const [label, key] of [
    ["1 a 7 dias", "dias_1_7"],
    ["8 a 29 dias", "dias_8_29"],
    ["30 dias ou mais", "dias_30_mais"],
  ] as const) {
    assert.equal(
      positionBands.rows.find((row) => row.faixa_posicao === label)?.["parcela.saldo"] ?? 0,
      snapshot?.[key],
    );
  }
}
async function compareAging(): Promise<void> {
  const aging = await fixed("atraso_por_faixa");
  const bands = await run({ ...debt, groupBy: ["faixa_atraso"] });
  for (const row of aging) {
    const band = bands.rows.find((item) => item.faixa_atraso === row.faixa);
    assert.equal(band?.["parcela.saldo"] ?? 0, row.saldo);
    assert.equal(band?.["parcela.parcelas"] ?? 0, row.parcelas);
  }
}
void it("reconciles parcelas_vencidas, saldo_vencido, posicao_recebiveis and receita_mensal", async () => {
  await cleanup();
  const before = await overdueTotals();
  const { orders } = await seed();
  const afterSeed = await overdueTotals();
  await comparePosition();
  await compareAging();
  assert.equal(afterSeed.amount, afterSeed.listedAmount);
  assert.equal(afterSeed.count, afterSeed.listed);
  assert.equal(afterSeed.amount, afterSeed.position);
  assert.deepEqual(afterSeed, {
    ...before,
    amount: before.amount + 975,
    count: before.count + 10,
    payers: before.payers + 5,
    listed: before.listed + 10,
    listedAmount: before.listedAmount + 975,
    balance: before.balance + 975,
    overduePayers: before.overduePayers + 5,
    position: before.position + 975,
  });
  assert.equal(afterSeed.amount, afterSeed.balance);
  assert.equal(afterSeed.payers, afterSeed.overduePayers);
  const legacy = await run({ ...debt, measures: ["saldo", "parcelas", "pagadores"] });
  assert.deepEqual(legacy.rows, [
    { saldo: afterSeed.amount, parcelas: afterSeed.count, pagadores: afterSeed.payers },
  ]);
  const monthly = await fixed("receita_mensal", { period });
  const payments = await run({
    dataset: "recebiveis",
    period,
    groupBy: ["mes"],
    measures: ["pagamento.recebido"],
  });
  for (const row of monthly)
    assert.equal(
      payments.rows.find((item) => item.mes === row.mes)?.["pagamento.recebido"] ?? 0,
      row.recebido,
    );
  const oldSeries = await run({
    dataset: "recebiveis",
    period,
    groupBy: ["mes"],
    measures: ["previsto", "ticket"],
  });
  const derived = await run({
    dataset: "recebiveis",
    groupBy: ["mes"],
    period,
    measures: ["parcela.previsto", "parcela.saldo", "parcela.ticket", "parcela.pagadores"],
  });
  assert.deepEqual(
    derived.rows.map((row) => row.mes),
    monthly.map((row) => row.mes),
  );
  for (const [index, row] of monthly.entries()) {
    const values = derived.rows[index]!;
    assert.equal(values["parcela.previsto"], oldSeries.rows[index]?.previsto);
    assert.equal(values["parcela.ticket"], oldSeries.rows[index]?.ticket);
    const payers = Number(values["parcela.pagadores"]);
    assert.ok(payers >= orders.length);
    assert.equal(values["parcela.previsto"], row.previsto);
    assert.equal(values["parcela.saldo"], row.em_aberto);
    assert.equal(values["parcela.ticket"], Math.round((Number(row.previsto) * 100) / payers) / 100);
  }
  const id = orders[0]!.installmentIds[1]!;
  await db.installment.update({ where: { id }, data: { waivedAt: now, waivedReason: "teste" } });
  const afterWaiver = await run(debt);
  assert.deepEqual(afterWaiver.rows, [
    {
      "parcela.saldo": before.amount + 875,
      "parcela.parcelas": before.count + 9,
      "parcela.pagadores": before.payers + 5,
    },
  ]);
});
for (const parent of ["order", "payer"] as const)
  void it("retains the documented deleted " + parent + " discrepancy", async () => {
    await cleanup();
    const before = await overdueTotals();
    const order = await createInstallmentOrder({ dueDate: "2020-03-14" });
    const data = { deletedAt: now };
    await (parent === "order"
      ? db.order.update({ where: { id: order.orderId }, data })
      : db.payer.update({ where: { id: order.payerId }, data }));
    assert.deepEqual(await overdueTotals(), {
      ...before,
      listed: before.listed + 1,
      listedAmount: before.listedAmount + 100,
      position: before.position + 100,
      recent: before.recent + 100,
    });
  });

void it("captures the current time once when a catalog request omits the clock", async (context) => {
  await cleanup();
  await createInstallmentOrder({ dueDate: "2020-03-14" });
  context.mock.timers.enable({ apis: ["Date"], now });
  const request = createCatalogClientForRequest({ db, staffUser: staff("ADMIN") });
  context.mock.timers.setTime(new Date("2020-04-15T12:00:00Z").getTime());
  for (const key of ["parcelas_vencidas", "posicao_recebiveis", "saldo_vencido"]) {
    const result = await request.run(key);
    assert.equal(result.status, "ok");
    assert.deepEqual(result.rows, await fixed(key));
  }
});

void it("uses the same São Paulo midnight for the legacy dataset and facts", async () => {
  await cleanup();
  const order = await createInstallmentOrder({ dueDate: today });
  const filters = [overdue, { column: "pagador", operator: "eq", value: order.payerId }];
  for (const measure of ["parcelas", "parcela.parcelas"]) {
    const input = { ...debt, filters, measures: [measure] };
    const sameDay = await run(input, new Date("2020-03-16T02:59:59Z"));
    const nextDay = await run(input, new Date("2020-03-16T03:00:00Z"));
    assert.equal(sameDay.rows[0]?.[measure], 0);
    assert.equal(nextDay.rows[0]?.[measure], 1);
  }
});
void it("reconciles confirmed marks with frequencia_turma and frequencia_semanal", async () => {
  await seed();
  const measures = ["chamada.presencas", "chamada.marcacoes", "chamada.frequencia"];
  for (const [key, dimension] of [
    ["frequencia_turma", "turma"],
    ["frequencia_semanal", "faixa_etaria"],
  ] as const) {
    const weekly = await fixed(key, key === "frequencia_turma" ? { filters: { ano: "2020" } } : {});
    if (key === "frequencia_turma") {
      const byWeek = await run({
        dataset: "recebiveis",
        period,
        measures,
        groupBy: ["turma", "semana"],
      });
      assert.deepEqual(
        byWeek.rows.map((row) => [
          row.turma,
          row.semana,
          row["chamada.presencas"],
          row["chamada.marcacoes"],
        ]),
        weekly.map((row) => [row.turma, row.semana, row.presencas, row.marcacoes]),
      );
    }
    const present = weekly.reduce((sum, row) => sum + Number(row.presencas), 0);
    const marked = weekly.reduce((sum, row) => sum + Number(row.marcacoes), 0);
    const { rows } = await run({ dataset: "recebiveis", period, measures, groupBy: [dimension] });
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!["chamada.presencas"], present);
    assert.equal(rows[0]!["chamada.marcacoes"], marked);
    assert.equal(rows[0]!["chamada.frequencia"], (100 * present) / marked);
  }
});
void it("receita e frequência por turma joins already grouped facts and matches classTickets membership", async () => {
  const { classId } = await seed();
  const screen = await caller().dashboard.classTickets({ year: 2020, date: "2020-02-29" });
  const input = questions[2]!.input;
  const expected = {
    turma: TEST_PREFIX + "Portal Fatos",
    "parcela.previsto": 1000,
    "chamada.frequencia": 80,
  };
  const pair = await run(input);
  assert.deepEqual(pair.rows, [expected]);
  const request = { ...input, measures: [...input.measures, "matricula.ativos"] };
  const all = await run(request);
  assert.equal(screen.rows.find((row) => row.id === classId)?.active, 5);
  assert.deepEqual(all.rows, [{ ...expected, "matricula.ativos": 5 }]);
  const monthly = await run({
    ...request,
    groupBy: ["mes", "turma"],
    sort: { column: "parcela.previsto", direction: "desc" },
  });
  assert.deepEqual(
    monthly.rows,
    ["2020-01", "2020-02"].map((mes) => ({
      ...expected,
      mes,
      "parcela.previsto": 500,
      "matricula.ativos": 5,
    })),
  );
});
void it("keeps student and payer identities local and aligns the six evaluation questions", async () => {
  const { orders } = await seed();
  const answers = [];
  for (const example of questions) answers.push(await run(example.input));
  const local = answers[3]!;
  const low = local.rows.filter(
    (row) => Number(row["chamada.frequencia"]) < 75 && Number(row["parcela.saldo"]) > 0,
  );
  assert.equal(low.length, 1);
  assert.equal(low[0]?.aluno_id, orders[0]!.studentIds[0]);
  assert.equal(low[0]?.["parcela.saldo"], 175);
  assert.equal(local.model.rows, undefined);
  assert.equal(local.model.rowCount, 0);
  const payer = await run({
    ...debt,
    groupBy: ["pagador"],
    filters: [{ column: "pagador", operator: "eq", value: orders[0]!.payerId }],
  });
  assert.equal(payer.rows[0]?.pagador_id, orders[0]!.payerId);
  assert.equal(payer.model.rows, undefined);
  assert.deepEqual(answers[4]?.rows, [
    { faixa_etaria: "Idade não informada", "chamada.frequencia": 80 },
  ]);
  assert.deepEqual(
    answers[5]?.rows.map((row) => row["parcela.previsto"]),
    [500, 500],
  );
});
if (globalThis.process.env.FACT_VOLUME === "1")
  void it("measures six reads at ten times the fixtures", async (context) => {
    await seed(50);
    for (const example of questions) {
      const timings = [];
      for (let trial = 0; trial < 5; trial++) {
        const start = performance.now();
        const result = await run(example.input);
        timings.push(performance.now() - start);
        assert.ok(result.rows.length > 0);
      }
      context.diagnostic(
        example.question + " " + String(timings.toSorted((left, right) => left - right)[2]),
      );
    }
  });
void it("keeps unassigned and ambiguous charges once and resolves all shared keys at the event", async () => {
  const { orders, semesterId, stageId } = await seed();
  const shared = await run({
    dataset: "recebiveis",
    period,
    groupBy: ["ano", "estagio", "trilha", "faixa_etaria"],
    measures: ["parcela.previsto", "chamada.marcacoes", "matricula.ativos"],
  });
  assert.deepEqual(shared.rows, [
    {
      ano: "2020",
      estagio: "GRE64DASH",
      trilha: TEST_PREFIX + "Track",
      faixa_etaria: "Idade não informada",
      "parcela.previsto": 1000,
      "chamada.marcacoes": 15,
      "matricula.ativos": 5,
    },
  ]);
  const other = await seedClass({ teacherId: TEACHER.id, stageId, semesterId, code: "Segunda" });
  await db.enrollment.create({
    data: {
      studentId: orders[0]!.studentIds[0]!,
      classId: other,
      entryDate: new Date("2020-01-10"),
      exitDate: new Date("2020-02-10"),
      exitReason: "COMPLETED",
    },
  });
  const membership = await run({
    dataset: "recebiveis",
    period: { from: "2020-01", to: "2020-01" },
    groupBy: ["aluno.turma.professor"],
    measures: ["matricula.ativos"],
  });
  assert.deepEqual(
    membership.rows.map((row) => row["matricula.ativos"]),
    [5],
  );
  const grouped = await run({
    dataset: "recebiveis",
    period,
    groupBy: ["turma.professor"],
    measures: ["parcela.previsto", "parcela.ticket"],
  });
  const teacher = await db.user.findUniqueOrThrow({
    where: { id: TEACHER.id },
    select: { name: true },
  });
  assert.deepEqual(
    grouped.rows.map((row) => [
      row["turma.professor"],
      row["turma.professor_id"],
      row["parcela.previsto"],
      row["parcela.ticket"],
    ]),
    [[teacher.name, TEACHER.id, 1000, 100]],
  );
  await assertClassAttributes(other, stageId);
  assert.equal(grouped.model.rows, undefined);
  await createInstallmentOrder({ dueDate: "2020-02-10" });
  const missing = await run({
    dataset: "recebiveis",
    period,
    groupBy: ["turma.professor", "turma.estagio", "turma.estagio.trilha"],
    measures: ["parcela.previsto"],
  });
  assert.ok(
    missing.rows.some(
      (row) =>
        row["turma.professor"] === "Sem turma (sem professor)" &&
        row["turma.estagio"] === "Sem turma" &&
        row["turma.estagio.trilha"] === "Sem turma",
    ),
  );
  const split = await run(questions[2]!.input);
  assert.deepEqual(
    split.rows.toSorted((left, right) => String(left.turma).localeCompare(String(right.turma))),
    [
      { turma: TEST_PREFIX + "Portal Fatos", "parcela.previsto": 900, "chamada.frequencia": 80 },
      { turma: "Sem turma", "parcela.previsto": 100, "chamada.frequencia": null },
      { turma: "Várias turmas", "parcela.previsto": 100, "chamada.frequencia": null },
    ],
  );
});
void it("keeps the chat billing alias and restricts mixed student results to matching debt", async () => {
  const { orders } = await seed();
  const alias = await run({
    ...debt,
    groupBy: ["origem", "situacao"],
    measures: ["parcela.previsto"],
  });
  assert.deepEqual(alias.rows, [
    { origem: "TUITION", situacao: "OVERDUE", "parcela.previsto": 1000 },
  ]);
  const student = await run({
    ...questions[3]!.input,
    filters: [overdue, { column: "pagador", operator: "eq", value: orders[0]!.payerId }],
  });
  assert.equal(student.rows.length, 1);
  assert.equal(student.rows[0]?.aluno_id, orders[0]!.studentIds[0]);
  const totals = await run({ ...questions[2]!.input, groupBy: [] });
  assert.deepEqual(totals.rows, [{ "parcela.previsto": 1000, "chamada.frequencia": 80 }]);
});

void it("rejects mixed filtered scalars and keeps a zero finance total and empty grouped result", async () => {
  const { orders } = await seed();
  for (const filter of [
    overdue,
    { column: "pagador", operator: "eq", value: orders[0]!.payerId },
    { column: "tipo_cobranca", operator: "eq", value: "MATERIAL" },
  ]) {
    const scoped = await run(
      {
        dataset: "recebiveis",
        measures: ["parcela.parcelas", "matricula.ativos"],
        groupBy: ["aluno"],
        filters: [filter],
      },
      new Date("2020-07-01T12:00:00Z"),
    );
    assert.equal(scoped.analysis?.excludedStudents, undefined, filter.column);
  }
  const paid = {
    ...debt,
    filters: [
      { column: "situacao", operator: "eq", value: "PAID" },
      { column: "pagador", operator: "eq", value: orders[0]!.payerId },
    ],
  };
  const mixed = { ...paid, measures: [...debt.measures, "chamada.frequencia", "matricula.ativos"] };
  const result = await runDataset({ db, client: "chat", staffUser: staff("ADMIN") }, mixed);
  assert.equal(result.status, "invalid");
  const standalone = await run(paid);
  assert.deepEqual(standalone.rows, [
    { "parcela.saldo": 0, "parcela.parcelas": 0, "parcela.pagadores": 0 },
  ]);
  const empty = await run({ ...mixed, groupBy: ["turma"] });
  assert.deepEqual(empty.rows, []);
  const selected = await run({
    ...mixed,
    groupBy: ["turma"],
    filters: [{ column: "pagador", operator: "eq", value: orders[0]!.payerId }],
  });
  assert.equal(selected.rows[0]?.["parcela.pagadores"], 1);
  assert.equal(selected.rows[0]?.["chamada.frequencia"], 80);
  assert.equal(selected.rows[0]?.["matricula.ativos"], 5);
});

void it("caps attendance by São Paulo day but includes later allocations on the due-month ledger", async () => {
  await seed();
  const input = {
    dataset: "recebiveis",
    period,
    groupBy: [],
    measures: ["chamada.marcacoes", "parcela.saldo", "parcela.previsto"],
  };
  const early = await run(input, new Date("2020-02-10T02:59:59Z"));
  const late = await run(input, new Date("2020-02-10T03:00:00Z"));
  assert.deepEqual(early.rows, [
    { "chamada.marcacoes": 5, "parcela.saldo": 975, "parcela.previsto": 1000 },
  ]);
  assert.deepEqual(late.rows, [
    { "chamada.marcacoes": 10, "parcela.saldo": 975, "parcela.previsto": 1000 },
  ]);
  const vacation = await run(
    { dataset: "recebiveis", groupBy: [], measures: ["matricula.ativos"] },
    new Date("2020-07-01T12:00:00Z"),
  );
  assert.deepEqual(vacation.rows, [{ "matricula.ativos": 0 }]);
  const active = await run(
    { dataset: "recebiveis", groupBy: ["estagio"], measures: ["aluno.total"] },
    new Date("2020-07-01T12:00:00Z"),
  );
  assert.equal(active.rows[0]?.estagio, "Sem estágio");
  assert.ok(vacation.analysis?.excludedStudents);
  assert.equal(vacation.analysis.excludedStudents, active.rows[0]?.["aluno.total"]);
  assert.ok(!JSON.stringify(vacation.model).includes("excludedStudents"));
});

async function reconcileSnapshots(clock: Date): Promise<{
  regular: readonly import("../../src/catalog/definition.js").Row[];
  demand: { rows: { id: string; label: string }[] };
}> {
  const dashboard = caller(undefined, clock).dashboard;
  const answers = [];
  for (const example of snapshotQuestions)
    answers.push(await run({ dataset: "recebiveis", ...example.input }, clock));
  assert.equal(answers[4]!.rows[0]!["aluno.total"], await dashboard.activeStudentCount());
  const metrics = await readAdminDashboardMetrics({ database: db, now: clock });
  assert.equal(
    answers[1]!.rows.find((row) => row.entrada === "Neste mês")?.["aluno.total"] ?? 0,
    metrics.activeStudents.newThisMonth,
  );
  const pending = await dashboard.pending({ kind: "allocation" });
  assert.equal(answers[5]!.rows[0]!["interessado.total"], pending.total);
  const demand = await dashboard.pedagogicalDemand({});
  const regular = answers[3]!.rows.filter((row) => row.situacao === "Aguardando turma regular");
  assert.equal(
    regular.reduce((sum, row) => sum + Number(row["interessado.alunos"]), 0),
    demand.rows.reduce((sum, row) => sum + row.waiting, 0),
  );

  assert.deepEqual(answers[3]!.model.rows, answers[3]!.rows);
  return { regular, demand };
}
void it("matches today's dashboard on the existing fixture population", async () => {
  await ensureDashboardUsers();
  await reconcileSnapshots(new Date());
});
void it("reconciles current registrations, new students, allocation and regular demand", async () => {
  const { orders, stageId } = await seed();
  const studentId = orders[0]!.studentIds[0]!;
  await db.student.update({ where: { id: studentId }, data: { createdAt: now } });
  const prefix = TEST_PREFIX + "FilaFatos";
  try {
    await db.admissionCandidate.createMany({
      data: [
        { studentId, scheduleType: "REGULAR" as const },
        { studentId, scheduleType: "VIP" as const },
        { scheduleType: "REGULAR" as const },
        { scheduleType: "PERSONALIZED" as const },
        {},
      ].map((fields, index) => ({
        ...fields,
        stageId,
        fullName: prefix + String(index),
        email: "fila@example.com",
        recordedById: TEACHER.id,
        allocationPendingAt: now,
      })),
    });
    const { regular, demand } = await reconcileSnapshots(now);
    const stage = demand.rows.find((row) => row.id === stageId)!;
    assert.equal(regular.find((row) => row.estagio === stage.label)?.["interessado.alunos"], 2);
  } finally {
    await db.$executeRaw`delete from "AdmissionCandidate" where full_name like ${prefix + "%"}`;
  }
});

void it("keeps one active student on exit, transfer and concurrent classes and excludes suspended students", async () => {
  const { orders, stageId, semesterId } = await seed();
  const other = await seedClass({ stageId, semesterId, teacherId: TEACHER.id, code: "Destino" });
  const ids = orders.map((order) => order.studentIds[0]!);
  await db.$transaction(async (tx) => {
    await tx.pedagogicalProgress.updateMany({
      where: { enrollment: { studentId: { in: ids.slice(0, 2) } } },
      data: { endDate: new Date(today), endReason: "COMPLETED" },
    });
    await tx.enrollment.updateMany({
      where: { studentId: { in: ids.slice(0, 2) } },
      data: { exitDate: new Date(today), exitReason: "COMPLETED" },
    });
  });
  for (const studentId of ids.slice(1, 3))
    await db.enrollment.create({
      data: {
        studentId,
        classId: other,
        entryDate: new Date(today),
        exitDate: new Date("2020-04-01"),
        exitReason: "COMPLETED",
      },
    });
  await db.student.update({ where: { id: ids[3]! }, data: { status: "SUSPENDED" } });
  const local = await run({
    dataset: "recebiveis",
    groupBy: ["aluno", "turma"],
    measures: ["aluno.total"],
  });
  const classes = ids.map((id) => local.rows.find((row) => row.aluno_id === id)?.turma);
  assert.deepEqual(classes, [
    "Sem turma",
    TEST_PREFIX + "Portal Destino",
    "Várias turmas",
    undefined,
    TEST_PREFIX + "Portal Fatos",
  ]);
  assert.equal(local.model.rows, undefined);
  assert.equal(local.model.rowCount, 0);
});
void it("computes raw aggregates before joins and windows after aggregation", async () => {
  await seed();
  const result = await run({
    dataset: "recebiveis",
    period,
    groupBy: ["estagio", "mes"],
    measures: ["parcela.ticket", "parcela.previsto", "chamada.frequencia", "matricula.ativos"],
    expressions: [
      { as: "variacao", expr: { fn: "pct_change", args: ["parcela.ticket"] } },
      { as: "mediana", expr: { fn: "median", args: ["parcela.previsto"] } },
      { as: "por_ativo", expr: { fn: "div", args: ["parcela.previsto", "matricula.ativos"] } },
    ],
  });
  assert.deepEqual(
    result.rows.map((row) => [row.variacao, row.mediana, row.por_ativo]),
    [
      [null, 100, 100],
      [0, 100, 100],
    ],
  );
  assert.match(result.analysis!.formulas[0]!.formula, /variação percentual/u);
});

// Compare the privacy of the axis with and without a date constraint.
async function unscopedProjection(
  staffUser: ReturnType<typeof staff>,
  raw: JsonValue,
): Promise<CatalogResult> {
  const request = validateFacts({ staffUser, client: "chat" }, raw);
  assert.ok(request);
  const rows = await readFacts({ db: db.$kysely, today, request: { ...request, period } });
  return projectFacts(request, rows);
}
void it("keeps person rows out of result messages and history across two fixture populations", async () => {
  const input = {
    dataset: "recebiveis",
    groupBy: ["aluno"],
    measures: ["chamada.frequencia", "parcela.previsto"],
  };
  const observe = async (expected: number, endToEnd: boolean): Promise<string> => {
    const store = memoryChatStore();
    const model = scriptedChatModel([
      datasetStep(
        { groupBy: input.groupBy, measures: input.measures, ...(endToEnd ? { period } : {}) },
        { input: 10, output: 5, key: "fatos" },
      ),
      textStep("Confira a tabela.", { input: 10, output: 5 }),
    ]);
    const views: string[] = [];
    store.dataset = async ({ staffUser, onAggregate }, raw) => {
      const session = { db, staffUser, client: "chat", now, onAggregate } as const;
      const result = endToEnd
        ? await runDataset(session, raw)
        : await unscopedProjection(staffUser, raw);
      assert.equal(result.status, "ok");
      assert.equal(result.rows.length, expected);
      views.push(JSON.stringify(result.model));
      return result;
    };
    const response = await memoryResponder({ createModel: () => model }, store)(
      { db, staffUser: staff("SYSTEM_ADMIN"), now },
      chatRequest({ question: "Receita e frequência por aluno?" }),
    );
    assert.match(await response.text(), /"analysis"/u);
    assert.equal(views.length, 1);
    assert.equal(model.doStreamCalls.length, 2);
    const record = store.records.at(-1)!;
    const history = historyMessages(
      [{ role: "ASSISTANT", text: record.text, toolCalls: record.toolCalls }],
      staff("SYSTEM_ADMIN"),
    );
    const payload = JSON.stringify([model.doStreamCalls[1]?.prompt, views, history]);
    assert.match(payload, /withheld/u);
    assert.doesNotMatch(payload, /aluno_id|Observação privada/u);
    return payload;
  };
  await cleanup();
  await observe(0, true);
  await seed(4);
  const populated = await observe(4, true);
  const unscoped = await observe(4, false);
  await seed(4);
  assert.equal(await observe(4, true), populated);
  assert.equal(await observe(4, false), unscoped);
});

void it("keeps one-class aggregates identical across databases with different identities and notes", async () => {
  const first = await observeClass("Observação privada A");
  const second = await observeClass("Observação privada B");
  assert.notEqual(first.id, second.id);
  assert.deepEqual(first.model, second.model);
});

async function observeClass(
  notes: string,
): Promise<{ id: string; model: Awaited<ReturnType<typeof run>>["model"] }> {
  const { orders, classId } = await seed(1);
  const id = orders[0]!.studentIds[0]!;
  await db.student.update({ where: { id }, data: { notes } });
  await db.class.update({
    where: { id: classId },
    data: { portalClassName: notes, teacher: { update: { name: notes } } },
  });
  const result = await run({
    dataset: "recebiveis",
    groupBy: ["turma"],
    measures: ["chamada.marcacoes"],
  });
  assert.equal(result.rows[0]?.turma, notes);
  assert.deepEqual(result.model.rows, [{ turma: "GRE64DASH", "chamada.marcacoes": 3 }]);
  assert.ok(!JSON.stringify(result.model).includes(notes));
  return { id, model: result.model };
}

void it("counts only events inside both inclusive semester boundaries", async () => {
  const { orders } = await seed(2);
  const dates = ["2020-02-11", "2020-02-12", "2020-06-15", "2020-06-16"];
  for (const [index, id] of orders.flatMap((order) => order.installmentIds).entries())
    await db.installment.update({ where: { id }, data: { dueDate: new Date(dates[index]!) } });
  const result = await run({
    dataset: "recebiveis",
    measures: ["parcela.parcelas"],
    groupBy: ["mes"],
    period: { from: "2020-02-12", to: "2020-06-15" },
  });
  assert.deepEqual(result.rows, [
    { mes: "2020-02", "parcela.parcelas": 1 },
    { mes: "2020-06", "parcela.parcelas": 1 },
  ]);
  assert.deepEqual(result.period, {
    kind: "semester",
    name: "12/02/2020 a 15/06/2020",
    start: "2020-02-12",
    end: "2020-06-15",
  });
});

async function assertClassAttributes(classId: string, stageId: string): Promise<void> {
  const attributes = async (): Promise<Awaited<ReturnType<typeof run>>["rows"]> => {
    const groupBy = [
      "turma.professor",
      "turma.estagio",
      "turma.estagio.trilha",
      "turma.semestre",
      "turma.formato",
      "turma.horario",
    ];
    const { rows } = await run({
      dataset: "recebiveis",
      period,
      groupBy,
      measures: ["parcela.previsto"],
    });
    assert.equal(
      rows.reduce((sum, row) => sum + Number(row["parcela.previsto"]), 0),
      1000,
    );
    return rows.toSorted(
      (left, right) => Number(left["parcela.previsto"]) - Number(right["parcela.previsto"]),
    );
  };
  const same = await attributes();
  assert.equal(same.length, 1);
  const { track } = await db.stage.findUniqueOrThrow({
    where: { id: stageId },
    include: { track: true },
  });
  const stage = await db.stage.create({
    data: {
      trackId: track.id,
      name: TEST_PREFIX + "Segundo",
      internalCode: "GRE64DASH2",
      sequence: 2,
    },
  });
  await db.class.update({
    where: { id: classId },
    data: { teacherId: OTHER_TEACHER.id, sharedStageId: stage.id, format: "ONLINE" },
  });
  const [mixed] = await attributes();
  assert.equal(mixed?.["parcela.previsto"], 100);
  assert.equal(mixed?.["turma.professor"], "Vários professores");
  assert.equal(mixed?.["turma.professor_id"], "");
  assert.equal(mixed?.["turma.estagio"], "Vários estágios");
  assert.equal(mixed?.["turma.estagio.trilha"], track.name);
  assert.equal(mixed?.["turma.formato"], "Vários formatos");
  assert.equal(mixed?.["turma.semestre"], TEST_PREFIX + "2084.1");
  assert.equal(mixed?.["turma.horario"], "Sem horário");
  const otherTrack = await db.track.create({
    data: { name: TEST_PREFIX + "Outra", productLineId: track.productLineId, status: "ACTIVE" },
  });
  await db.stage.update({ where: { id: stage.id }, data: { trackId: otherTrack.id } });
  const [different] = await attributes();
  assert.equal(different?.["turma.estagio.trilha"], "Várias trilhas");
}

void it("attributes late payment to the new class for cash and the class at maturity for collection", async () => {
  const { orders, stageId, semesterId } = await seed(1);
  const order = orders[0]!;
  const studentId = order.studentIds[0]!;
  const other = await seedClass({ stageId, semesterId, teacherId: TEACHER.id, code: "Destino" });
  const transfer = new Date("2020-02-20");
  await db.$transaction(async (tx) => {
    await tx.pedagogicalProgress.updateMany({
      where: { enrollment: { studentId } },
      data: { endDate: transfer, endReason: "COMPLETED" },
    });
    await tx.enrollment.updateMany({
      where: { studentId },
      data: { exitDate: transfer, exitReason: "COMPLETED" },
    });
    await tx.enrollment.create({
      data: {
        studentId,
        classId: other,
        entryDate: transfer,
        progressRecords: { create: { stageId, startDate: transfer } },
      },
    });
    await tx.paymentEntry.updateMany({
      where: { payerId: order.payerId },
      data: { date: new Date("2020-03-01") },
    });
  });
  const query = { dataset: "recebiveis", groupBy: ["mes", "turma"] };
  const rate = await run({ ...query, period, measures: ["parcela.taxa_recebimento"] });
  assert.deepEqual(
    rate.rows.map((row) => [row.mes, row.turma, row["parcela.taxa_recebimento"]]),
    [
      ["2020-01", TEST_PREFIX + "Portal Fatos", 25],
      ["2020-02", TEST_PREFIX + "Portal Fatos", 0],
    ],
  );
  const cash = await run({
    ...query,
    period: { from: "2020-03", to: "2020-03" },
    measures: ["pagamento.recebido"],
  });
  assert.deepEqual(cash.rows, [
    { mes: "2020-03", turma: TEST_PREFIX + "Portal Destino", "pagamento.recebido": 25 },
  ]);
});
void it("counts only confirmed marks in the original class through São Paulo today", async () => {
  const { orders, classId, semesterId, stageId } = await seed(2);
  await db.student.update({
    where: { id: orders[0]!.studentIds[0]! },
    data: { deletedAt: now },
  });
  const studentId = orders[1]!.studentIds[0]!;
  const nextClass = await seedClass({
    code: "Transfer",
    semesterId,
    stageId,
    teacherId: TEACHER.id,
  });
  const old = await db.enrollment.findFirstOrThrow({ where: { studentId, classId } });
  const session = await seedSession({
    classId: nextClass,
    date: "2020-02-10",
    attendanceConfirmedAt: now,
  });
  await db.attendance.create({
    data: { enrollmentId: old.id, classSessionId: session, status: "PRESENT" },
  });

  for (const [instant, expected] of [
    ["2020-02-11T02:59:59Z", 2],
    ["2020-02-11T03:00:00Z", 3],
  ] as const) {
    const clock = new Date(instant);
    const weeks = await caller(undefined, clock).dashboard.weeklyAttendance({ year: 2020 });
    assert.equal(
      weeks.reduce((sum, row) => sum + row.marked, 0),
      expected,
    );
    const result = await run(
      {
        dataset: "recebiveis",
        period,
        measures: ["chamada.marcacoes"],
        groupBy: [],
      },
      clock,
    );
    assert.equal(result.rows[0]?.["chamada.marcacoes"], expected);
  }
});

void it("ignores existing marks on cancelled or unconfirmed sessions in both weekly and fact totals", async () => {
  const { classId } = await seed(1);
  const enrollment = await db.enrollment.findFirstOrThrow({ where: { classId } });
  const cancelled = await seedSession({
    classId,
    date: "2020-02-12",
    status: "CANCELLED",
    attendanceConfirmedAt: null,
  });
  const pending = await seedSession({ classId, date: "2020-02-13", attendanceConfirmedAt: null });
  for (const classSessionId of [cancelled, pending]) {
    await db.attendance.create({
      data: { classSessionId, enrollmentId: enrollment.id, status: "PRESENT" },
    });
  }
  await assert.rejects(
    db.classSession.update({
      where: { id: cancelled },
      data: { attendanceConfirmedAt: now },
    }),
    /ClassSession_cancel_facts_check/,
  );
  const weeks = await caller(undefined, now).dashboard.weeklyAttendance({ year: 2020 });
  assert.equal(
    weeks.reduce((sum, row) => sum + row.marked, 0),
    3,
  );
  assert.equal(
    weeks.reduce((sum, row) => sum + row.present, 0),
    0,
  );
  const result = await run({
    dataset: "recebiveis",
    period,
    measures: ["chamada.marcacoes", "chamada.presencas"],
    groupBy: [],
  });
  assert.deepEqual(result.rows, [{ "chamada.marcacoes": 3, "chamada.presencas": 0 }]);
});
