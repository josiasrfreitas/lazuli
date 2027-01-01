import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";

import { db, type Prisma } from "@lazuli/db";
import { financeCreateOrderInputSchema, type CreateMonthlyContractInput } from "@lazuli/validators";

import { finance } from "../../src/finance/index.js";
import { ADMIN, caller, ensureAdminUser } from "../support/finance-test-support.js";
import {
  cleanContractMaterialFixture,
  contractMaterialFixture,
  TEST_MATERIAL_SETTINGS,
} from "../support/contract-material-fixture.js";

const PREFIX = "P05 contract integration ";
const TERM_MONTHS = 12;
const PRINCIPAL_CENTS = 300_000;
const MAXIMUM_DISCOUNT_PCT = 20;
const DUE_SAMPLE_COUNT = 3;
const ON_TIME_INSTANT = new Date("2026-01-31T12:00:00Z");
const OVERDUE_INSTANT = new Date("2026-02-02T12:00:00Z");
const settings = {
  tuitionCeilingCents: 25_000,
  maximumDiscountPct: MAXIMUM_DISCOUNT_PCT,
  punctualityDiscountPct: MAXIMUM_DISCOUNT_PCT,
  fixedLateFeeCents: 500,
  interestRatePctMonthly: 2,
  cancellationFeePct: 10,
  materialPriceCents: 0,
  ...TEST_MATERIAL_SETTINGS,
};

async function cleanup(disconnect = true): Promise<void> {
  const contracts = await db.contract.findMany({
    where: { payer: { name: { startsWith: PREFIX } } },
    select: { id: true },
  });
  const ids = contracts.map((row) => row.id);
  await cleanContractMaterialFixture(db, { prefix: PREFIX, contractIds: ids });
  const orders = await db.order.findMany({
    where: { contractId: { in: ids } },
    select: { id: true },
  });
  const payments = await db.paymentEntry.findMany({
    where: { payer: { name: { startsWith: PREFIX } } },
    select: { id: true },
  });
  const paymentIds = payments.map((row) => row.id);
  await db.paymentAllocation.deleteMany({ where: { paymentEntryId: { in: paymentIds } } });
  await db.paymentEntry.deleteMany({ where: { id: { in: paymentIds } } });
  await db.installmentAdjustment.deleteMany({
    where: { installment: { orderId: { in: orders.map((row) => row.id) } } },
  });
  await db.installment.deleteMany({ where: { orderId: { in: orders.map((row) => row.id) } } });
  await db.order.deleteMany({ where: { contractId: { in: ids } } });
  await db.contract.deleteMany({ where: { id: { in: ids } } });
  await db.payer.deleteMany({ where: { name: { startsWith: PREFIX } } });
  await db.student.deleteMany({ where: { fullName: { startsWith: PREFIX } } });
  await db.financeSettings.deleteMany({ where: { id: "singleton" } });
  if (disconnect) await db.$disconnect();
}

async function fixture(): Promise<{
  payer: { id: string; name: string };
  student: { id: string; fullName: string };
  values: CreateMonthlyContractInput;
}> {
  const payer = await db.payer.create({ data: { name: `${PREFIX}payer` } });
  const student = await db.student.create({
    data: { fullName: `${PREFIX}student`, status: "ACTIVE" },
  });
  await db.financeSettings.upsert({
    where: { id: "singleton" },
    create: { id: "singleton", ...settings },
    update: settings,
  });
  const values = {
    commandId: randomUUID(),
    payerId: payer.id,
    studentId: student.id,
    agreedOn: "2026-03-15",
    startsOn: "2026-03-15",
    durationMonths: TERM_MONTHS,
    firstDueDate: "2026-01-31",
    monthlyAmountCents: 25_000,
    punctualityDiscountPct: MAXIMUM_DISCOUNT_PCT,
    material: await contractMaterialFixture(db, PREFIX),
  };
  return { payer, student, values };
}

async function creationIsAtomicAndStable(): Promise<void> {
  const { values } = await fixture();
  await assert.rejects(
    db.$transaction(async (transaction) => {
      await finance(transaction, ADMIN.id).createMonthlyContract(values);
      throw new Error("simulated commit failure");
    }),
    /simulated commit failure/,
  );
  assert.equal(await db.contract.count({ where: { commandId: values.commandId } }), 0);
  const created = await db.$transaction((transaction) =>
    finance(transaction, ADMIN.id).createMonthlyContract(values),
  );
  assert.equal(created.principalAmountCents, PRINCIPAL_CENTS);
  assert.equal(created.endsOn, "2027-03-15");
  assert.equal(created.installmentCount, TERM_MONTHS);
  const order = await db.order.findFirstOrThrow({
    where: { contractId: created.id, kind: "TUITION" },
    include: { installments: { orderBy: { sequenceNumber: "asc" } } },
  });
  assert.equal(order.kind, "TUITION");
  assert.deepEqual(
    order.installments
      .slice(0, DUE_SAMPLE_COUNT)
      .map((row) => row.dueDate.toISOString().split("T")[0]),
    ["2026-01-31", "2026-02-28", "2026-03-31"],
  );
  await db.financeSettings.update({
    where: { id: "singleton" },
    data: { interestRatePctMonthly: 5, maximumDiscountPct: 10, fixedLateFeeCents: 1000 },
  });
  const replay = await db.$transaction((transaction) =>
    finance(transaction, ADMIN.id).createMonthlyContract(values),
  );
  assert.equal(replay.id, created.id);
  assert.equal(await db.contract.count({ where: { commandId: values.commandId } }), 1);
  await assert.rejects(
    db.$transaction((transaction) =>
      finance(transaction, ADMIN.id).createMonthlyContract({
        ...values,
        monthlyAmountCents: 24_000,
      }),
    ),
    /dados diferentes/,
  );
  const persisted = await db.contract.findUniqueOrThrow({ where: { id: created.id } });
  assert.equal(Number(persisted.interestRatePctMonthly), 2);
  assert.equal(Number(persisted.maximumDiscountPct), MAXIMUM_DISCOUNT_PCT);
  assert.equal(persisted.fixedLateFeeCents, 500);
}

async function listingSearchAndStatus(): Promise<void> {
  const { payer, student, values } = await fixture();
  const created = await db.$transaction((transaction) =>
    finance(transaction, ADMIN.id).createMonthlyContract(values),
  );
  const list = await finance(db, ADMIN.id).listContracts({ page: 1 });
  assert.equal(list.rows.find((row) => row.id === created.id)?.payer.id, payer.id);
  const matching = await finance(db, ADMIN.id).listContracts({ page: 1, query: payer.name });
  assert.equal(
    matching.rows.find((row) => row.id === created.id)?.student.fullName,
    student.fullName,
  );
  const missing = await finance(db, ADMIN.id).listContracts({
    page: 1,
    query: "sem aluno nem pagador",
  });
  assert.equal(missing.total, 0);
  const onTime = await finance(db, ADMIN.id).listContracts({ page: 1, now: ON_TIME_INSTANT });
  assert.equal(onTime.rows.find((row) => row.id === created.id)?.status, "EM_DIA");
  const overdue = await finance(db, ADMIN.id).listContracts({ page: 1, now: OVERDUE_INSTANT });
  assert.equal(overdue.rows.find((row) => row.id === created.id)?.status, "INADIMPLENTE");
  const overdueFilter = await finance(db, ADMIN.id).listContracts({
    page: 1,
    status: "INADIMPLENTE",
    payerId: payer.id,
    now: OVERDUE_INSTANT,
  });
  assert.deepEqual(
    overdueFilter.rows.map((row) => row.id),
    [created.id],
  );
  await db.installment.updateMany({
    where: { order: { contractId: created.id } },
    data: { waivedAt: OVERDUE_INSTANT, waivedReason: "Teste de situação financeira" },
  });
  const waived = await finance(db, ADMIN.id).listContracts({ page: 1, now: OVERDUE_INSTANT });
  assert.equal(waived.rows.find((row) => row.id === created.id)?.status, "SEM_SALDO");
  const waivedFilter = await finance(db, ADMIN.id).listContracts({
    page: 1,
    status: "SEM_SALDO",
    payerId: payer.id,
    now: OVERDUE_INSTANT,
  });
  assert.deepEqual(
    waivedFilter.rows.map((row) => row.id),
    [created.id],
  );
}

async function listFiltersBeforePagination(): Promise<void> {
  const first = await fixture();
  const second = await fixture();
  const third = await fixture();
  const overdue = await db.$transaction((tx) =>
    finance(tx, ADMIN.id).createMonthlyContract(first.values),
  );
  const future = await db.$transaction((tx) =>
    finance(tx, ADMIN.id).createMonthlyContract({
      ...second.values,
      agreedOn: "2026-04-15",
      startsOn: "2026-10-15",
      firstDueDate: "2026-12-31",
    }),
  );
  const sameDay = await db.$transaction((tx) =>
    finance(tx, ADMIN.id).createMonthlyContract({ ...third.values, agreedOn: "2026-04-15" }),
  );
  const service = finance(db, ADMIN.id);
  const byPayer = await service.listContracts({ page: 1, payerId: second.payer.id });
  assert.deepEqual(
    byPayer.rows.map((row) => row.id),
    [future.id],
  );
  const byStudent = await service.listContracts({ page: 1, studentId: first.student.id });
  assert.deepEqual(
    byStudent.rows.map((row) => row.id),
    [overdue.id],
  );
  const byTerm = await service.listContracts({
    page: 1,
    startsFrom: "2027-08-01",
    endsTo: "2027-09-01",
  });
  assert.deepEqual(
    byTerm.rows.map((row) => row.id),
    [future.id],
  );
  const byStatus = await service.listContracts({
    page: 1,
    status: "EM_DIA",
    now: OVERDUE_INSTANT,
  });
  assert.deepEqual(
    byStatus.rows.map((row) => row.id),
    [future.id],
  );
  assert.equal(byStatus.total, 1);
  const ordered = await service.listContracts({ page: 1, now: OVERDUE_INSTANT });
  const ids = ordered.rows.map((row) => row.id);
  assert.notEqual(ids.indexOf(overdue.id), -1);
  assert.notEqual(ids.indexOf(future.id), -1);
  assert.notEqual(ids.indexOf(sameDay.id), -1);
  assert.ok(ids.indexOf(future.id) < ids.indexOf(overdue.id));
  assert.ok(ids.indexOf(sameDay.id) < ids.indexOf(overdue.id));
  assert.deepEqual(
    ids.filter((id) => id === future.id || id === sameDay.id),
    future.id > sameDay.id ? [future.id, sameDay.id] : [sameDay.id, future.id],
  );
  const noMatch = await service.listContracts({
    page: 1,
    payerId: first.payer.id,
    status: "EM_DIA",
    now: OVERDUE_INSTANT,
  });
  assert.deepEqual(noMatch.rows, []);
  assert.equal(noMatch.total, 0);
}

async function statusFilterPagesWithoutLoadingEveryRow(): Promise<void> {
  const { payer, values } = await fixture();
  const created: string[] = [];
  for (let index = 0; index < 26; index += 1) {
    // One student per contract: each contract sells the same book.
    const student = await db.student.create({
      data: { fullName: `${PREFIX}status page ${index}`, status: "ACTIVE" },
    });
    const contract = await db.$transaction((tx) =>
      finance(tx, ADMIN.id).createMonthlyContract({
        ...values,
        studentId: student.id,
        commandId: randomUUID(),
        agreedOn: "2026-04-15",
        startsOn: "2026-10-15",
        firstDueDate: "2026-12-31",
      }),
    );
    created.push(contract.id);
  }
  const service = finance(db, ADMIN.id);
  const filter = { payerId: payer.id, status: "EM_DIA" as const, now: OVERDUE_INSTANT };
  const first = await service.listContracts({ ...filter, page: 1 });
  const second = await service.listContracts({ ...filter, page: 2 });
  assert.equal(first.total, 26);
  assert.equal(second.total, 26);
  assert.equal(first.rows.length, 25);
  assert.equal(second.rows.length, 1);
  const pageIds = [...first.rows, ...second.rows].map((row) => row.id);
  assert.deepEqual(new Set(pageIds), new Set(created));
  assert.equal(
    pageIds.every((id, index) => index === 0 || pageIds[index - 1]! > id),
    true,
  );
}

async function statusFilterRespectsPaymentAndCancellation(): Promise<void> {
  const { payer, values } = await fixture();
  const created = await db.$transaction((tx) =>
    finance(tx, ADMIN.id).createMonthlyContract({ ...values, installmentCount: 1 }),
  );
  const installment = await db.installment.findFirstOrThrow({
    where: { order: { contractId: created.id } },
    select: { id: true, amountCents: true },
  });
  await db.paymentEntry.create({
    data: {
      payerId: payer.id,
      date: OVERDUE_INSTANT,
      amountCents: installment.amountCents,
      method: "PIX",
      allocations: {
        create: { installmentId: installment.id, amountCents: installment.amountCents },
      },
    },
  });
  const service = finance(db, ADMIN.id);
  const paid = await service.listContracts({
    page: 1,
    status: "QUITADO",
    payerId: payer.id,
    now: OVERDUE_INSTANT,
  });
  assert.deepEqual(
    paid.rows.map((row) => row.id),
    [created.id],
  );
  await db.order.updateMany({
    where: { contractId: created.id },
    data: { cancelledAt: OVERDUE_INSTANT, cancelledReason: "Teste de cancelamento" },
  });
  const cancelled = await service.listContracts({
    page: 1,
    status: "CANCELADO",
    payerId: payer.id,
    now: OVERDUE_INSTANT,
  });
  assert.deepEqual(
    cancelled.rows.map((row) => row.id),
    [created.id],
  );
}

void before(async () => {
  await db.$connect();
  await cleanup(false);
  await ensureAdminUser();
});
void beforeEach(() => cleanup(false));
void after(() => cleanup());

void describe("special contract plan persistence", { concurrency: 1 }, () => {
  void it("persists cent remainders and lists the actual plan without changing the term", async () => {
    const { values } = await fixture();
    const special = { ...values, durationMonths: 4, installmentCount: 3 };
    const created = await db.$transaction((tx) =>
      finance(tx, ADMIN.id).createMonthlyContract(special),
    );
    assert.equal(created.principalAmountCents, 100_000);
    assert.equal(created.endsOn, "2026-07-15");
    assert.equal(created.installmentCount, 3);
    assert.equal(created.uniformInstallmentAmountCents, null);
    const persisted = await db.order.findFirstOrThrow({
      where: { contractId: created.id, kind: "TUITION" },
      include: { installments: { orderBy: { sequenceNumber: "asc" } } },
    });
    assert.equal(persisted.installmentCount, 3);
    assert.deepEqual(
      persisted.installments.map((row) => row.amountCents),
      [33333, 33333, 33334],
    );
    assert.deepEqual(
      persisted.installments.map((row) => row.dueDate.toISOString().slice(0, 10)),
      ["2026-01-31", "2026-02-28", "2026-03-31"],
    );
    const list = await finance(db, ADMIN.id).listContracts({ page: 1 });
    assert.equal(
      list.rows.find((row) => row.id === created.id)?.uniformInstallmentAmountCents,
      null,
    );
    const replay = await db.$transaction((tx) =>
      finance(tx, ADMIN.id).createMonthlyContract(special),
    );
    assert.equal(replay.id, created.id);
    await assert.rejects(
      db.$transaction((tx) =>
        finance(tx, ADMIN.id).createMonthlyContract({ ...special, installmentCount: 2 }),
      ),
      /dados diferentes/,
    );
    assert.equal(await db.contract.count({ where: { commandId: special.commandId } }), 1);
  });
  void it("rolls back a special plan and persists the uniform three-charge agreement", async () => {
    const { values } = await fixture();
    const special = { ...values, installmentCount: 3 };
    await assert.rejects(
      db.$transaction(async (tx) => {
        await finance(tx, ADMIN.id).createMonthlyContract(special);
        throw new Error("special plan rollback");
      }),
      /special plan rollback/,
    );
    assert.equal(await db.contract.count({ where: { commandId: values.commandId } }), 0);
    assert.equal(await db.order.count({ where: { contract: { commandId: values.commandId } } }), 0);
    const created = await db.$transaction((tx) =>
      finance(tx, ADMIN.id).createMonthlyContract(special),
    );
    assert.equal(created.uniformInstallmentAmountCents, 100_000);
    assert.equal(created.principalAmountCents, 300_000);
    assert.equal(created.endsOn, "2027-03-15");
    const order = await db.order.findFirstOrThrow({
      where: { contractId: created.id, kind: "TUITION" },
      include: { installments: true },
    });
    assert.deepEqual(
      order.installments.map((row) => row.amountCents),
      [100_000, 100_000, 100_000],
    );
    const listed = await finance(db, ADMIN.id).listContracts({ page: 1 });
    assert.equal(
      listed.rows.find((row) => row.id === created.id)?.uniformInstallmentAmountCents,
      100_000,
    );
  });
});

type RenewedTerms = {
  offered: (number | null)[];
  renewed: (number | null)[];
  standard: number | null;
  cancellation: number | null;
};
/** Renews a contract registered with these terms, and reads what both sides hold. */
async function renewTerms(
  registered: Prisma.ContractUncheckedUpdateInput,
  typed: Partial<CreateMonthlyContractInput> = {},
): Promise<RenewedTerms> {
  const { values } = await fixture();
  const original = await db.$transaction((tx) =>
    finance(tx, ADMIN.id).createMonthlyContract(values),
  );
  await db.contract.update({ where: { id: original.id }, data: registered });
  const offered = await caller().finance.renewalTerms({ contractId: original.id });
  const created = await db.$transaction((tx) =>
    finance(tx, ADMIN.id).createMonthlyContract({
      ...values,
      material: undefined,
      commandId: randomUUID(),
      renewedFromId: original.id,
      agreedOn: "2027-03-16",
      startsOn: "2027-03-16",
      firstDueDate: "2027-03-31",
      punctualityDiscountPct: undefined,
      ...typed,
    }),
  );
  const row = await db.contract.findUniqueOrThrow({ where: { id: created.id } });
  const number = (value: Prisma.Decimal | null): number | null => value && Number(value);
  return {
    offered: [offered.offer.punctualityDiscountPct, offered.offer.interestRatePctMonthly],
    renewed: [number(row.punctualityDiscountPct), number(row.interestRatePctMonthly)],
    standard: number(row.standardPunctualityDiscountPct),
    cancellation: number(row.cancellationFeePct),
  };
}

void it("keeps the paid contract and enrollment in the paid filter after a linked tuition is removed", async () => {
  const { values, student, payer } = await fixture();
  const now = new Date("2026-03-31T12:00:00Z");
  await db.$transaction(async (tx) => {
    const service = finance(tx, ADMIN.id);
    const contract = await service.createMonthlyContract({
      ...values,
      durationMonths: 1,
      installmentCount: 1,
      firstDueDate: "2026-03-31",
      punctualityDiscountPct: 0,
    });
    const linked = await service.createOrder(
      financeCreateOrderInputSchema.parse({
        commandId: randomUUID(),
        contractId: contract.id,
        kind: "TUITION",
        beneficiaryStudentIds: [student.id],
        principalAmountCents: 5000,
        firstDueDate: "2026-03-31",
      }),
    );
    const options = { studentId: student.id, page: 1, now };
    const list = await service.installments(
      { studentId: student.id, page: 1, pageSize: 25, view: "all" },
      now,
    );
    assert.equal(list.view, "all");
    const active = list.rows.find(
      (row) => row.origin === "TUITION" && row.orderId !== linked.order.id,
    );
    assert.ok(active);
    await service.registerPayment({
      commandId: randomUUID(),
      payerId: payer.id,
      date: new Date("2026-03-31"),
      amountCents: 25_000,
      method: "PIX",
      allocations: [{ installmentId: active.installmentId, amountCents: 25_000 }],
    });
    const paid = { ...options, status: "QUITADO" as const };
    const beforeRemoval = await service.listEnrollments(paid);
    assert.equal(beforeRemoval.total, 0);
    await service.cancelCharge(
      { commandId: randomUUID(), orderId: linked.order.id, reason: "Lançada em dobro" },
      now,
    );
    const empty = { ...options, status: "SEM_SALDO" as const };
    for (const page of [
      await service.listEnrollments(options),
      await service.listContracts(options),
      await service.listEnrollments(paid),
      await service.listContracts(paid),
    ]) {
      assert.equal(page.total, 1);
      assert.deepEqual(
        page.rows.map(({ id, status }) => [id, status]),
        [[contract.id, "QUITADO"]],
      );
    }
    for (const page of [await service.listEnrollments(empty), await service.listContracts(empty)]) {
      assert.equal(page.total, 0);
      assert.deepEqual(page.rows, []);
    }
  });
});

void describe("monthly contract creation", { concurrency: 1 }, () => {
  void it("renews the same student's contract with an optional enrollment fee on its own date", async () => {
    const { values } = await fixture();
    const original = await db.$transaction((tx) =>
      finance(tx, ADMIN.id).createMonthlyContract({ ...values, enrollmentFeeCents: 12_500 }),
    );
    const renewal = {
      ...values,
      material: undefined,
      commandId: randomUUID(),
      renewedFromId: original.id,
      agreedOn: "2027-03-16",
      startsOn: "2027-03-16",
      firstDueDate: "2027-03-31",
    };
    const created = await db.$transaction((tx) =>
      finance(tx, ADMIN.id).createMonthlyContract({
        ...renewal,
        enrollmentFeeCents: 12_500,
        enrollmentFeeDueDate: "2027-02-17",
      }),
    );
    const persisted = await db.contract.findUniqueOrThrow({
      where: { id: created.id },
      include: { orders: { include: { installments: true } } },
    });
    assert.equal(persisted.studentId, values.studentId);
    assert.equal(persisted.renewedFromId, original.id);
    assert.equal(Number(persisted.interestRatePctMonthly), 2);
    assert.deepEqual(persisted.orders.map((order) => order.kind).toSorted(), [
      "ENROLLMENT_FEE",
      "TUITION",
    ]);
    const fee = persisted.orders.find((order) => order.kind === "ENROLLMENT_FEE");
    assert.equal(fee?.installments[0]?.amountCents, 12_500);
    assert.equal(fee?.installments[0]?.dueDate.toISOString().slice(0, 10), "2027-02-17");
  });
  const withoutPunctuality = {
    punctualityDiscountPct: null,
    standardPunctualityDiscountPct: null,
  };

  void it("renews a contract registered without terms, and keeps it without them", async () => {
    // As an imported contract is: it was not created on this screen.
    const none = await renewTerms({
      commandId: null,
      commandFingerprint: null,
      ...withoutPunctuality,
      interestRatePctMonthly: null,
      cancellationFeePct: null,
      tuitionCeilingCents: null,
      maximumDiscountPct: null,
    });
    assert.deepEqual(none.offered, [null, null]);
    assert.deepEqual(none.renewed, [null, null]);
    assert.equal(none.standard, null);
    assert.equal(none.cancellation, null);
  });
  void it("carries a single missing term beside the ones registered", async () => {
    const interest = await renewTerms({ interestRatePctMonthly: null });
    assert.equal(interest.renewed[1], null);
    assert.notEqual(interest.renewed[0], null);
    const punctuality = await renewTerms(withoutPunctuality);
    assert.deepEqual(punctuality.renewed, [null, 2]);
  });
  void it("keeps terms agreed as zero as zero", async () => {
    const zero = await renewTerms({
      punctualityDiscountPct: 0,
      standardPunctualityDiscountPct: 0,
      interestRatePctMonthly: 0,
    });
    assert.deepEqual(zero.offered, [0, 0]);
    assert.deepEqual(zero.renewed, [0, 0]);
  });
  void it("takes the terms filled in, or left out, during the renewal", async () => {
    const filled = await renewTerms(
      { ...withoutPunctuality, interestRatePctMonthly: null },
      { punctualityDiscountPct: 4, interestRatePctMonthly: 1.5 },
    );
    assert.deepEqual(filled.renewed, [4, 1.5]);
    const cleared = await renewTerms(
      {},
      { punctualityDiscountPct: null, interestRatePctMonthly: null },
    );
    assert.deepEqual(cleared.renewed, [null, null]);
  });
  void it("accepts more installments than months and a price below the discount floor", async () => {
    const { values } = await fixture();
    const created = await db.$transaction((tx) =>
      finance(tx, ADMIN.id).createMonthlyContract({
        ...values,
        durationMonths: 2,
        installmentCount: 5,
        monthlyAmountCents: 10_000,
      }),
    );
    assert.equal(created.installmentCount, 5);
    assert.equal(created.principalAmountCents, 20_000);
    assert.equal(created.uniformInstallmentAmountCents, 4000);
  });
  void it("creates one enrollment fee charge due on the agreement date", async () => {
    const { values } = await fixture();
    const created = await db.$transaction((tx) =>
      finance(tx, ADMIN.id).createMonthlyContract({ ...values, enrollmentFeeCents: 12_500 }),
    );
    const orders = await db.order.findMany({
      where: { contractId: created.id },
      include: { installments: true },
    });
    assert.deepEqual(orders.map((order) => order.kind).toSorted(), [
      "ENROLLMENT_FEE",
      "MATERIAL",
      "TUITION",
    ]);
    const fee = orders.find((order) => order.kind === "ENROLLMENT_FEE");
    assert.equal(fee?.principalAmountCents, 12_500);
    assert.equal(fee?.installmentCount, 1);
    assert.deepEqual(
      fee?.installments.map((installment) => ({
        amountCents: installment.amountCents,
        dueDate: installment.dueDate.toISOString().slice(0, 10),
      })),
      [{ amountCents: 12_500, dueDate: values.agreedOn }],
    );
  });
  void it(
    "rolls back, retries once, and preserves financial conditions",
    creationIsAtomicAndStable,
  );
  void it(
    "searches and derives payment status without counting waivers as paid",
    listingSearchAndStatus,
  );
  void it(
    "filters parties, overlapping term and financial situation before counting",
    listFiltersBeforePagination,
  );
  void it(
    "keeps exact financial-status totals across two pages",
    statusFilterPagesWithoutLoadingEveryRow,
  );
  void it(
    "keeps paid and cancelled situations distinct",
    statusFilterRespectsPaymentAndCancellation,
  );
  void it("settles R$ 250 with R$ 100 + R$ 130 on time, once per command", async () => {
    const { payer, values } = await fixture();
    const contract = await db.$transaction((tx) =>
      finance(tx, ADMIN.id).createMonthlyContract({
        ...values,
        punctualityDiscountPct: 8,
        firstDueDate: "2026-03-31",
      }),
    );
    const order = await db.order.findFirstOrThrow({
      where: { contractId: contract.id, kind: "TUITION" },
      include: { installments: { orderBy: { sequenceNumber: "asc" } } },
    });
    assert.ok(order.installments[0]);
    const installmentId = order.installments[0].id;
    const batch = await db.$transaction((tx) =>
      finance(tx, ADMIN.id).batchReconcile({
        commandId: randomUUID(),
        date: new Date("2026-03-31T00:00:00Z"),
        method: "PIX",
        installmentIds: [installmentId],
      }),
    );
    assert.equal(batch.ok, false);
    assert.ok(batch.rows[0]);
    assert.equal(batch.rows[0].status, "REJECTED");
    assert.match(batch.rows[0].reason ?? "", /contratual ainda nao aceita reconciliacao/);
    const first = {
      commandId: randomUUID(),
      payerId: payer.id,
      date: new Date("2026-03-30T00:00:00Z"),
      amountCents: 10_000,
      method: "PIX" as const,
      allocations: [{ installmentId, amountCents: 10_000 }],
    };
    const second = {
      ...first,
      commandId: randomUUID(),
      date: new Date("2026-03-31T00:00:00Z"),
      amountCents: 13_000,
      allocations: [{ installmentId, amountCents: 13_000 }],
    };
    await assert.rejects(
      db.$transaction(async (tx) => {
        await finance(tx, ADMIN.id).registerPayment({
          ...first,
          amountCents: 23_000,
          allocations: [{ installmentId, amountCents: 23_000 }],
        });
        throw new Error("rollback after payment");
      }),
      /rollback after payment/,
    );
    assert.equal(await db.paymentEntry.count({ where: { payerId: payer.id } }), 0);
    assert.equal(await db.installmentAdjustment.count({ where: { installmentId } }), 0);
    await db.$transaction((tx) => finance(tx, ADMIN.id).registerPayment(first));
    assert.equal(await db.installmentAdjustment.count({ where: { installmentId } }), 0);
    const partial = await finance(db, ADMIN.id).installments(
      { view: "all", page: 1, pageSize: 25, search: payer.name },
      new Date("2026-03-30T12:00:00Z"),
    );
    assert.equal(partial.view, "all");
    const partialRow = partial.rows.find((row) => row.installmentId === installmentId);
    assert.ok(partialRow);
    assert.equal(partialRow.collectibleBalanceCents, 15_000);
    assert.equal(partialRow.onTimeAmountCents, 23_000);
    const result = await db.$transaction((tx) => finance(tx, ADMIN.id).registerPayment(second));
    const recorded = await db.paymentEntry.findUniqueOrThrow({
      where: { id: result.paymentEntry.id },
    });
    assert.equal(recorded.date.toISOString().slice(0, 10), "2026-03-31");
    assert.equal(recorded.createdById, ADMIN.id);
    assert.ok(recorded.createdAt instanceof Date);
    const replay = await db.$transaction((tx) => finance(tx, ADMIN.id).registerPayment(second));
    assert.equal(replay.paymentEntry.id, result.paymentEntry.id);
    assert.equal(await db.paymentEntry.count({ where: { payerId: payer.id } }), 2);
    const adjustments = await db.installmentAdjustment.findMany({ where: { installmentId } });
    assert.deepEqual(
      adjustments.map((row) => row.amountCents),
      [-2000],
    );
    assert.ok(adjustments[0]);
    assert.equal(adjustments[0].createdById, ADMIN.id);
    const paid = await finance(db, ADMIN.id).installments(
      { view: "paid", page: 1, pageSize: 25, search: payer.name },
      new Date("2026-03-31T12:00:00Z"),
    );
    assert.equal(paid.view, "paid");
    const paidRow = paid.rows.find((row) => row.installmentId === installmentId);
    assert.ok(paidRow);
    assert.equal(paidRow.paidAmountCents, 23_000);
    assert.equal(paidRow.collectibleBalanceCents, 0);
    await assert.rejects(
      db.$transaction((tx) =>
        finance(tx, ADMIN.id).registerPayment({
          ...second,
          amountCents: 12_000,
          allocations: [{ installmentId, amountCents: 12_000 }],
        }),
      ),
      /Identificador de pagamento ja usado/,
    );
    assert.equal(await db.installmentAdjustment.count({ where: { installmentId } }), 1);
  });

  void it("stores the agreed day 31 when the first due date is 28/02", async () => {
    const { values } = await fixture();
    const created = await db.$transaction((transaction) =>
      finance(transaction, ADMIN.id).createMonthlyContract({
        ...values,
        startsOn: "2027-02-01",
        firstDueDate: "2027-02-28",
        dueDay: 31,
        material: undefined,
      }),
    );
    const order = await db.order.findFirstOrThrow({
      where: { contractId: created.id, kind: "TUITION" },
      include: { installments: { orderBy: { sequenceNumber: "asc" } } },
    });
    assert.equal(order.dueDay, 31);
    assert.deepEqual(
      order.installments
        .slice(0, DUE_SAMPLE_COUNT)
        .map((row) => row.dueDate.toISOString().split("T")[0]),
      ["2027-02-28", "2027-03-31", "2027-04-30"],
    );
  });
});
