import { randomUUID } from "node:crypto";
import {
  allocateInstallment,
  cleanInstallmentsTestData,
  createInstallmentOrder,
} from "../support/finance-installments-test-support.js";
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { db } from "@lazuli/db";
import { readSource, sources } from "../../src/assistant/sources/index.js";
import { stageLabel, trackLabeler, semesterLabel } from "../../src/assistant/sources/labels.js";
import type { Row } from "../../src/assistant/result.js";
import { limit } from "../../src/assistant/sources/contract.js";
import {
  cleanStudentsListFixture,
  CLASS_B_CODE,
  seedStudentsListFixture,
  NOW,
  PREFIX,
  TEACHER_A_NAME,
  TEACHER_B_NAME,
} from "../support/students-list-test-support.js";

const paths = new Set(sources.flatMap((source) => source.paths));
const names = new Map<string, string>();
const teachers = new Set<string>();
const tokens = new Map<string, string>();
const privateTerm = "Synthetic Example";
before(async () => {
  await cleanStudentsListFixture();
  await seedStudentsListFixture();
  await db.stage.updateMany({ where: { name: PREFIX + "Stage" }, data: { internalCode: "E1" } });
  const people = await db.user.findMany({
    where: { name: { in: [TEACHER_A_NAME, TEACHER_B_NAME] } },
    select: { id: true },
  });
  for (const row of people) teachers.add(row.id);
  const student = await db.student.findFirstOrThrow({
    where: { fullName: { startsWith: PREFIX }, enrollments: { some: {} } },
    select: { id: true },
  });
  tokens.set(student.id, "ALUNO_001");
  names.set("ALUNO_001", privateTerm);
});
after(cleanStudentsListFixture);

function session(role: "SECRETARY" | "TEACHER" | "ADMIN"): Parameters<typeof readSource>[0] {
  return {
    db,
    requestId: "test",
    now: NOW,
    references: {
      stages: new Map<string, string>(),
      document: () => null,
      personIds: () => [],
      personRef: (value: string) => (names.has(value) ? value : null),
      token: (id: string) => {
        if (role !== "ADMIN" && teachers.has(id)) throw new Error("Denied field touched");
        const value = tokens.get(id) ?? "REF_" + String(tokens.size + 1);
        tokens.set(id, value);
        return value;
      },
      matchesName: (value: string | number | boolean | null, term: string) =>
        names.get(String(value)) === term,
    },
    authorize: () =>
      Promise.resolve({ actor: { id: "fixture", role, client: "chat" as const }, paths }),
  };
}

for (const nome of ["lista_turmas", "lista_alunos"]) {
  void it("does not tokenize restricted teachers in " + nome, async () => {
    const reply = await readSource(session("SECRETARY"), { nome });
    assert.equal(reply.status, "ok");
    assert.ok(reply.result.total > 0);
    assert.equal(
      reply.result.rows.some((row) => Object.hasOwn(row, "professor")),
      false,
    );
  });
}
for (const { key: nome } of sources) {
  void it("denies the teacher profile for " + nome, async () => {
    const reply = await readSource(session("TEACHER"), { nome });
    assert.deepEqual(reply, { status: "feedback", message: "Sem acesso." });
  });
}
void it("uses the stage code even with an empty name directory", async () => {
  const reply = await readSource(session("ADMIN"), {
    nome: "lista_alunos",
    filtros: { aluno: "ALUNO_001" },
  });
  assert.equal(reply.status, "ok");
  assert.equal(reply.result.rows[0]?.estagio, "E1");
  const miss = await readSource(session("ADMIN"), {
    nome: "lista_alunos",
    filtros: { estagio: "missing" },
  });
  assert.equal(miss.status, "feedback");
  assert.equal(miss.message.includes(PREFIX + "Stage"), false);
});
for (const filtros of [{ aluno: privateTerm }, { campoNome: "aluno", nomeContem: privateTerm }]) {
  void it(
    "returns only permitted references for " + Object.keys(filtros).join(" and "),
    async () => {
      const reply = await readSource(session("SECRETARY"), { nome: "lista_alunos", filtros });
      assert.equal(reply.status, "ok");
      assert.deepEqual(reply.result.filters, { aluno: ["ALUNO_001"] });
      assert.equal(reply.result.total, 1);
      assert.equal(JSON.stringify(reply).includes(privateTerm), false);
    },
  );
}
void it("does not echo unmatched names", async () => {
  const reply = await readSource(session("SECRETARY"), {
    nome: "lista_alunos",
    filtros: { campoNome: "aluno", nomeContem: "missing" },
  });
  assert.deepEqual(reply, {
    status: "feedback",
    message: "Nenhuma pessoa encontrada para esse termo.",
  });
});
void it("refuses oversized student results before tokenizing a single row", async (context) => {
  const prefix = "Assistant size fixture ";
  context.after(async () => {
    await db.student.deleteMany({ where: { fullName: { startsWith: prefix } } });
  });
  await db.student.createMany({
    data: Array.from({ length: limit + 1 }, (_value, index) => ({
      fullName: prefix + String(index),
      status: "ACTIVE" as const,
    })),
  });
  const reply = await readSource(session("SECRETARY"), { nome: "lista_alunos" });
  assert.deepEqual(reply, {
    status: "feedback",
    message: "Mais de 5000 linhas. Restrinja o período com de e ate (AAAA-MM-DD).",
  });
});

void it("orders students by registration timestamp then id across repeated reads", async (context) => {
  const date = "2043-11-03";
  const early = new Date(date + "T10:00:00Z");
  const late = new Date(date + "T11:00:00Z");
  const prefix = PREFIX + "Order ";
  const fixtures = [
    { id: "00000000-0000-4000-8000-000000000001", createdAt: late, fullName: prefix + "A" },
    { id: "00000000-0000-4000-8000-000000000003", createdAt: early, fullName: prefix + "B" },
    { id: "00000000-0000-4000-8000-000000000002", createdAt: early, fullName: prefix + "C" },
  ];
  context.after(async () => {
    await db.student.deleteMany({ where: { fullName: { startsWith: prefix } } });
  });
  for (const row of fixtures) {
    await db.student.create({ data: { ...row, status: "ACTIVE" } });
    tokens.set(row.id, "ALUNO_10" + row.id.slice(-1));
  }
  const request = { nome: "lista_alunos", filtros: { de: date, ate: date } };
  const first = await readSource(session("SECRETARY"), request);
  assert.equal(first.status, "ok");
  assert.deepEqual(
    first.result.rows.map((row) => row.aluno),
    ["ALUNO_102", "ALUNO_103", "ALUNO_101"],
  );
  assert.deepEqual(await readSource(session("SECRETARY"), request), first);
});

void it("keeps editable semester and track labels out of rows and suggestions", async () => {
  const reply = await readSource(session("ADMIN"), { nome: "lista_turmas" });
  assert.equal(reply.status, "ok");
  const fixture = reply.result.rows.find((row) => row.estagio === "E1");
  assert.equal(fixture?.semestre, "2044-02-01 a 2044-06-30");
  assert.match(String(fixture?.trilha), /^Trilha \d+$/u);
  for (const field of ["semestre", "trilha"]) {
    const miss = await readSource(session("ADMIN"), {
      nome: "lista_turmas",
      filtros: { [field]: "missing" },
    });
    assert.equal(JSON.stringify(miss).includes(PREFIX), false);
  }
});

void it("keeps distinct neutral labels after renaming and reserves null for missing records", async () => {
  const { references } = session("ADMIN");
  const track = await trackLabeler(references);
  const id = "stage-one";
  const label = stageLabel(references, { id, internalCode: privateTerm });
  assert.match(String(label), /^Estágio sem código \d+$/u);
  assert.equal(stageLabel(references, { id, internalCode: "Another label" }), label);
  assert.notEqual(stageLabel(references, { id: "stage-two", internalCode: privateTerm }), label);
  assert.equal(stageLabel(references, { id, internalCode: "E1" }), "E1");
  assert.equal(stageLabel(references, null), null);
  assert.equal(track(), null);
  const productLine = { key: "adult" };
  const name = "Adultos / English Main";
  assert.equal(track({ id: "main", productLine, name }), name);
  assert.match(
    String(track({ id: "custom", productLine: { key: "unknown" }, name })),
    /^Trilha \d+$/u,
  );
  assert.equal(semesterLabel({ name: "2044.1", startDate: NOW, endDate: NOW }), "2044.1");
});

async function addCustomStage(): Promise<void> {
  const current = await db.stage.findFirstOrThrow({
    where: { name: PREFIX + "Stage" },
    select: { id: true, track: { select: { productLineId: true } } },
  });
  await db.stage.update({
    where: { id: current.id },
    data: { name: PREFIX + "Renamed", internalCode: privateTerm },
  });
  const next = await db.stage.create({
    data: {
      name: PREFIX + "New",
      internalCode: "New_1.2-B",
      sequence: 1,
      track: { create: { productLineId: current.track.productLineId, name: PREFIX + "Custom" } },
    },
  });
  const group = await db.class.update({
    where: { internalCode: CLASS_B_CODE },
    data: { sharedStageId: next.id },
  });
  await db.pedagogicalProgress.updateMany({
    where: { enrollment: { classId: group.id } },
    data: { stageId: next.id },
  });
}

void describe("custom stage labels", () => {
  before(addCustomStage);
  beforeEach(async () => {
    await setCodes(privateTerm, "New_1.2-B");
  });
  void it("preserves custom stages and tracks across filtering, grouping and repeated turns", async () => {
    const reader = session("SECRETARY");
    const nome = "lista_alunos";
    const filtros = { matriculado_agora: true };
    const reply = await readSource(reader, { nome, filtros });
    assert.equal(reply.status, "ok");
    const { rows, total } = reply.result;
    assert.ok(rows.some((row) => row.estagio === "New_1.2-B"));
    assert.ok(rows.some((row) => /^Estágio sem código \d+$/u.test(String(row.estagio))));
    assert.ok(rows.every((row) => /^Trilha \d+$/u.test(String(row.trilha))));
    for (const field of ["estagio", "trilha"]) {
      const values = new Set(rows.map((row) => row[field]));
      assert.equal(values.size, 2);
      let count = 0;
      for (const value of values) {
        assert.equal(typeof value, "string");
        const filtered = await readSource(reader, {
          nome,
          filtros: { ...filtros, [field]: String(value) },
        });
        assert.equal(filtered.status, "ok");
        assert.deepEqual(
          filtered.result.rows,
          rows.filter((row) => row[field] === value),
        );
        count += filtered.result.total;
      }
      assert.equal(count, total);
    }
    assert.deepEqual(await readSource(reader, { nome, filtros }), reply);
  });

  for (const code of ["E1", "e1"]) {
    void it("separates repeated codes across tracks including " + code, async () => {
      await setCodes("E1", code);
      const reader = session("SECRETARY");
      const nome = "lista_alunos";
      const reply = await readSource(reader, { nome, filtros: { matriculado_agora: true } });
      assert.equal(reply.status, "ok");
      const rows = reply.result.rows;
      const stages = new Set(rows.map((row) => row.estagio));
      assert.equal(stages.size, 2);
      let count = 0;
      for (const estagio of stages) {
        assert.match(String(estagio), /^e1 · Trilha \d+$/iu);
        const filtered = await readSource(reader, {
          nome,
          filtros: { estagio: String(estagio).toLowerCase() },
        });
        assert.equal(filtered.status, "ok");
        assert.deepEqual(
          filtered.result.rows,
          rows.filter((row) => row.estagio === estagio),
        );
        assert.ok(
          filtered.result.rows.every(
            (row) =>
              row.estagio === row.estagio_turma &&
              row.estagio === String(row.estagio).split(" · ")[0] + " · " + String(row.trilha),
          ),
        );
        count += filtered.result.total;
      }
      assert.equal(count, reply.result.total);
    });
  }
  void it("disambiguates case variants within the same track", async (context) => {
    await setCodes("E1", "e1");
    const first = await db.stage.findFirstOrThrow({ where: { name: PREFIX + "Renamed" } });
    const second = await db.stage.findFirstOrThrow({ where: { name: PREFIX + "New" } });
    const where = { id: second.id };
    context.after(async () => {
      await db.stage.update({
        where,
        data: { trackId: second.trackId, sequence: second.sequence },
      });
    });
    await db.stage.update({
      where,
      data: { trackId: first.trackId, sequence: first.sequence + 1 },
    });
    const reader = session("SECRETARY");
    const nome = "lista_alunos";
    const reply = await readSource(reader, { nome, filtros: { matriculado_agora: true } });
    assert.equal(reply.status, "ok");
    const options = new Set(reply.result.rows.map((row) => String(row.estagio)));
    assert.equal(options.size, 2);
    const ambiguous = await readSource(reader, { nome, filtros: { estagio: "e1" } });
    assert.equal(ambiguous.status, "feedback");
    for (const estagio of options) {
      assert.match(estagio, /^e1 · Trilha \d+ · \d+$/iu);
      assert.ok(ambiguous.message.includes(estagio));
      const selected = await readSource(reader, { nome, filtros: { estagio } });
      assert.equal(selected.status, "ok");
      assert.deepEqual(
        selected.result.rows,
        reply.result.rows.filter((row) => row.estagio === estagio),
      );
    }
  });
  void it("keeps numeric identifiers private and does not treat missing values as literal null", async () => {
    const numeric = "0".repeat(11);
    await setCodes(numeric, "null");
    const reader = session("SECRETARY");
    const nome = "lista_alunos";
    const reply = await readSource(reader, { nome });
    assert.equal(reply.status, "ok");
    assert.ok(reply.result.rows.some((row) => row.estagio === null));
    assert.equal(JSON.stringify(reply).includes(numeric), false);
    const filtered = await readSource(reader, { nome, filtros: { estagio: "null" } });
    assert.equal(filtered.status, "ok");
    assert.ok(filtered.result.total > 0);
    assert.deepEqual(
      filtered.result.rows,
      reply.result.rows.filter((row) => row.estagio === "null"),
    );
  });
});

async function setCodes(first: string, second: string): Promise<void> {
  for (const [suffix, internalCode] of [
    ["Renamed", first],
    ["New", second],
  ] as const) {
    await db.stage.updateMany({ where: { name: PREFIX + suffix }, data: { internalCode } });
  }
}

const half = 5000;
const due = "2026-04-10";
const finalPayment = "2026-04-09";

async function reverseLastPayment(
  actorId: string,
  allocation: { id: string; paymentEntryId: string },
): Promise<void> {
  await db.paymentReversal.create({
    data: {
      commandId: randomUUID(),
      commandFingerprint: randomUUID(),
      createdById: actorId,
      paymentEntryId: allocation.paymentEntryId,
      kind: "CANCELLATION",
      occurredOn: new Date(due),
      amountCents: half,
      allocations: { create: { paymentAllocationId: allocation.id, amountCents: half } },
    },
  });
}

async function renegotiate(actorId: string, installmentId: string): Promise<void> {
  const newDueDate = new Date("2026-05-10");
  await db.installment.update({
    where: { id: installmentId },
    data: {
      dueDate: newDueDate,
      agreements: {
        create: {
          commandId: randomUUID(),
          commandFingerprint: randomUUID(),
          actorId,
          actorName: "Fixture",
          effectiveDate: new Date(due),
          previousDueDate: new Date(due),
          newDueDate,
          previousChargesCents: 0,
          reductionCents: 0,
          previousBalanceCents: half,
          reason: "Fixture",
        },
      },
    },
  });
}

function assertBalanceSplit(row: Row): void {
  const overdue = row.saldo_vencido_reais;
  const upcoming = row.saldo_a_vencer_reais;
  assert.ok(typeof overdue === "number" && typeof upcoming === "number");
  assert.equal(overdue + upcoming, row.saldo_reais);
  assert.equal(overdue, row.vencida_em_aberto ? row.saldo_reais : 0);
  assert.equal(upcoming, row.em_aberto && !row.vencida_em_aberto ? row.saldo_reais : 0);
}

void it("dates settlement only for full payment, including reversals and renegotiation", async (context) => {
  const admin = await db.user.findFirstOrThrow({ where: { name: PREFIX + "Admin" } });
  const order = await createInstallmentOrder({ dueDate: due, installmentCount: 4 });
  context.after(async () => {
    const where = { reversal: { createdById: admin.id } };
    await db.paymentReversalAllocation.deleteMany({ where });
    await db.paymentReversal.deleteMany({ where: { createdById: admin.id } });
    await db.installmentAgreement.deleteMany({ where: { actorId: admin.id } });
    await cleanInstallmentsTestData();
  });
  const [partial, paid, reversed, negotiated] = order.installmentIds;
  assert.ok(partial && paid && reversed && negotiated);
  for (const installmentId of order.installmentIds) {
    await allocateInstallment({ payerId: order.payerId, installmentId, amounts: [half] });
  }
  for (const installmentId of [paid, reversed]) {
    const [last] = await allocateInstallment({
      payerId: order.payerId,
      installmentId,
      amounts: [half],
    });
    assert.ok(last);
    await db.paymentEntry.update({
      where: { id: last.paymentEntryId },
      data: { date: new Date(finalPayment) },
    });
    if (installmentId === reversed) await reverseLastPayment(admin.id, last);
  }
  await renegotiate(admin.id, negotiated);
  const reader = session("ADMIN");
  const reply = await readSource(reader, {
    nome: "lista_parcelas",
    filtros: { pedido: reader.references.token(order.orderId) },
  });
  assert.equal(reply.status, "ok");
  const byId = new Map(reply.result.rows.map((row) => [row.parcela, row]));
  const actual = order.installmentIds.map((id) => {
    const row = byId.get(reader.references.token(id));
    assert.ok(row);
    assertBalanceSplit(row);
    return [row.situacao, row.grupo, row.saldo_reais, row.quitacao, row.dias_atraso];
  });
  assert.deepEqual(actual, [
    ["OVERDUE", "normal", 50, null, 6580],
    ["PAID", "normal", 0, finalPayment, null],
    ["OVERDUE", "normal", 50, null, 6580],
    ["OVERDUE", "acordo", 50, null, 6550],
  ]);
});

void it("retains reais for every monetary column even on an empty date range", async () => {
  const date = "2099-10-01";
  const reply = await readSource(session("ADMIN"), {
    nome: "lista_parcelas",
    filtros: { de: date, ate: date },
  });
  assert.equal(reply.status, "ok");
  assert.equal(reply.result.total, 0);
  const columns = reply.result.columns.filter((column) => column.name.endsWith("_reais"));
  assert.equal(columns.length, 7);
  for (const column of columns) assert.equal(column.unit, "reais");
});

void it("excludes settled and waived balances from aging and keeps zero before maturity", async (context) => {
  context.after(cleanInstallmentsTestData);
  const order = await createInstallmentOrder({ dueDate: due, installmentCount: 3 });
  const [late, waived, future] = order.installmentIds;
  assert.ok(late && waived && future);
  const [payment] = await allocateInstallment({
    payerId: order.payerId,
    installmentId: late,
    amounts: [half * 2],
  });
  assert.ok(payment);
  const lateDate = "2026-04-15";
  await db.paymentEntry.update({
    where: { id: payment.paymentEntryId },
    data: { date: new Date(lateDate) },
  });
  await db.installment.update({
    where: { id: waived },
    data: { waivedAt: NOW, waivedReason: "Fixture" },
  });
  await db.installment.update({ where: { id: future }, data: { dueDate: new Date("2045-02-10") } });
  const reader = session("ADMIN");
  const reply = await readSource(reader, {
    nome: "lista_parcelas",
    filtros: { pedido: reader.references.token(order.orderId) },
  });
  assert.equal(reply.status, "ok");
  const byId = new Map(reply.result.rows.map((row) => [row.parcela, row]));
  const actual = order.installmentIds.map((id) => {
    const row = byId.get(reader.references.token(id));
    assert.ok(row);
    assertBalanceSplit(row);
    return [row.situacao, row.em_aberto, row.quitacao, row.dias_atraso];
  });
  assert.deepEqual(actual, [
    ["PAID", false, lateDate, null],
    ["WAIVED", false, null, null],
    ["UPCOMING", true, null, 0],
  ]);
});

void it("counts active students once even when a contract expired and respects contract access", async (test) => {
  const nome = "lista_alunos";
  const filtros = { matriculado_agora: true };
  const read = async (): Promise<Row[]> => {
    const reply = await readSource(session("ADMIN"), { nome, filtros });
    assert.equal(reply.status, "ok");
    return reply.result.rows;
  };
  const before = await read();
  const studentId = [...tokens].find(([, token]) => token === "ALUNO_001")?.[0];
  assert.ok(studentId);
  const payer = await db.payer.create({ data: { name: PREFIX + "Contract coverage" } });
  const payerId = payer.id;
  test.after(async () => {
    await db.contract.deleteMany({ where: { payerId } });
    await db.payer.delete({ where: { id: payerId } });
  });
  const common = { payerId, studentId, startsOn: new Date("2044-01-01") };
  await db.contract.createMany({
    data: [
      { ...common, endsOn: new Date("2044-04-14") },
      { ...common, endsOn: new Date("2044-03-01") },
      { ...common, startsOn: new Date("2044-04-16"), endsOn: new Date("2044-12-31") },
    ],
  });
  const afterExpiry = await read();
  assert.equal(afterExpiry.length, before.length);
  assert.deepEqual(
    afterExpiry.filter((row) => row.contrato_vencido).map((row) => row.aluno),
    ["ALUNO_001"],
  );
  const restricted = await readSource(session("SECRETARY"), { nome, filtros });
  assert.equal(restricted.status, "ok");
  assert.ok(restricted.result.rows.every((row) => !("contrato_vencido" in row)));
  const forbidden = await readSource(session("SECRETARY"), {
    nome,
    filtros: { contrato_vencido: true },
  });
  assert.equal(forbidden.status, "feedback");
  await db.contract.create({ data: { ...common, endsOn: new Date("2044-04-15") } });
  assert.deepEqual(await read(), before);
});
