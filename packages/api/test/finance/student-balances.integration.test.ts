import { readOverdueContracts } from "../../src/finance/internal/overdue-contracts.js";
import {
  financialPendingStudentWhere,
  financialPendingStudentFacts,
} from "../../src/finance/internal/pending-students.js";
import { overdueStudents } from "../../src/finance/internal/overdue-students.js";
import assert from "node:assert/strict";
import { after, beforeEach, it } from "node:test";
import { db } from "@lazuli/db";
import { deriveInstallmentLedgers } from "@lazuli/domain";
import { finance, type StudentOverdueTotal } from "../../src/finance/index.js";
import {
  createFinancialRulesFixture,
  createInstallmentOrder,
  cleanInstallmentsTestData,
  INSTALLMENTS_PREFIX,
} from "../support/finance-installments-test-support.js";

const now = new Date("2026-03-01T02:30:00Z"); // February 28 in São Paulo.
beforeEach(cleanInstallmentsTestData);
after(async () => {
  await cleanInstallmentsTestData();
  await db.$disconnect();
});

void it("aggregates adjusted orders in parity with the pure ledger while keeping due-today, settled and empty orders", async () => {
  const fixture = await createFinancialRulesFixture();
  const [studentId] = fixture.studentIds;
  assert.ok(studentId);
  const sibling = await db.student.create({
    data: { fullName: `${INSTALLMENTS_PREFIX}Sibling balances` },
  });
  const future = await createInstallmentOrder({ dueDate: "2026-04-01" });
  const empty = await createInstallmentOrder();
  await db.installment.deleteMany({ where: { orderId: empty.orderId } });
  const none = await db.student.create({ data: { fullName: `${INSTALLMENTS_PREFIX}No balances` } });
  const values = {
    studentIds: [
      studentId,
      sibling.id,
      future.studentIds[0]!,
      empty.studentIds[0]!,
      none.id,
      studentId,
    ],
    now,
  };
  const today = await finance(db, "balances-test-admin").studentOverdueTotals(values);
  assert.deepEqual(
    today.map((row) => row.overdueCents),
    [0, 0, 0, 0, 0, 0],
  );
  assert.deepEqual(
    today.map((row) => row.hasActiveOrder),
    [true, false, true, true, false, true],
  );
  const tomorrow = new Date("2026-03-01T03:00:00Z");
  const installments = await db.installment.findMany({
    where: { orderId: fixture.orderId },
    select: {
      amountCents: true,
      dueDate: true,
      waivedAt: true,
      adjustments: { where: { deletedAt: null }, select: { amountCents: true } },
      allocations: {
        where: { deletedAt: null, paymentEntry: { deletedAt: null } },
        select: { amountCents: true },
      },
    },
  });
  const ledgers = deriveInstallmentLedgers({
    now: tomorrow,
    installments: installments.map((row) => ({ ...row, orderCancelledAt: null })),
  });
  const expected = ledgers.reduce(
    (sum, row) => sum + (row.status === "OVERDUE" ? row.collectibleRemainingCents : 0),
    0,
  );
  assert.equal(expected, 6000);
  const result = await db.$transaction((transaction) =>
    finance(transaction, "balances-test-admin").studentOverdueTotals({ ...values, now: tomorrow }),
  );
  assert.deepEqual(
    result.map((row) => row.overdueCents),
    [expected, 0, 0, 0, 0, expected],
  );
});

void it("excludes deleted monetary facts and visibility scopes without multiplying adjustments by payments", async () => {
  const fixture = await createFinancialRulesFixture();
  const studentId = fixture.studentIds[0]!;
  const values = { studentIds: [studentId], now: new Date("2026-03-02T15:00:00Z") };
  const read = async (): Promise<StudentOverdueTotal> => {
    const rows = await finance(db, "balances-test-admin").studentOverdueTotals(values);
    return rows[0]!;
  };
  const overdueCents = async (): Promise<number> => {
    const balance = await read();
    return balance.overdueCents;
  };
  const hasActiveOrder = async (): Promise<boolean> => {
    const balance = await read();
    return balance.hasActiveOrder;
  };
  assert.equal(await overdueCents(), 6000);
  await db.installmentAdjustment.updateMany({
    where: { installmentId: fixture.partialId, amountCents: -400 },
    data: { deletedAt: now },
  });
  assert.equal(await overdueCents(), 6400);
  const allocation = await db.paymentAllocation.findFirstOrThrow({
    where: { installmentId: fixture.partialId },
    orderBy: { amountCents: "asc" },
  });
  await db.paymentEntry.update({
    where: { id: allocation.paymentEntryId },
    data: { deletedAt: now },
  });
  assert.equal(await overdueCents(), 6400 + allocation.amountCents);
  await db.paymentEntry.update({
    where: { id: allocation.paymentEntryId },
    data: { deletedAt: null },
  });
  await db.paymentAllocation.update({ where: { id: allocation.id }, data: { deletedAt: now } });
  assert.equal(await overdueCents(), 6400 + allocation.amountCents);
  await db.installment.update({ where: { id: fixture.partialId }, data: { deletedAt: now } });
  assert.deepEqual(await read(), { studentId, hasActiveOrder: true, overdueCents: 0 });
  await db.order.update({
    where: { id: fixture.orderId },
    data: { cancelledAt: now, cancelledReason: "Cancelamento de teste" },
  });
  assert.deepEqual(await read(), { studentId, hasActiveOrder: false, overdueCents: 0 });
  await db.order.update({
    where: { id: fixture.orderId },
    data: { cancelledAt: null, cancelledReason: null, deletedAt: now },
  });
  assert.equal(await hasActiveOrder(), false);
  await db.order.update({ where: { id: fixture.orderId }, data: { deletedAt: null } });
  await db.orderBeneficiary.updateMany({
    where: { orderId: fixture.orderId },
    data: { deletedAt: now },
  });
  assert.equal(await hasActiveOrder(), false);
  await db.orderBeneficiary.updateMany({
    where: { orderId: fixture.orderId },
    data: { deletedAt: null },
  });
  await db.student.update({ where: { id: studentId }, data: { deletedAt: now } });
  assert.equal(await hasActiveOrder(), false);
});

void it("shows an overdue termination order for its beneficiary across student and home reads", async () => {
  const { studentIds } = await createInstallmentOrder({ kind: "OTHER", dueDate: "2026-02-25" });
  const studentId = studentIds[0]!;
  const home = (await readOverdueContracts(db, now)).filter((row) => row.studentId === studentId);
  const where = await financialPendingStudentWhere(db, { kind: "overdue", now });
  const facts = await financialPendingStudentFacts(db, { kinds: ["overdue"], studentIds, now });
  const students = await overdueStudents(db, now);
  const [row] = await finance(db, "balances-test-admin").studentOverdueTotals({ studentIds, now });
  assert.deepEqual(
    {
      home: home.map((item) => item.balanceCents),
      matches: await db.student.count({ where: { AND: [where, { id: studentId }] } }),
      pending: facts.overdue.get(studentId),
      dashboard: students.find((item) => item.id === studentId)?.balance,
      row: row?.overdueCents,
    },
    {
      home: [10000],
      matches: 1,
      pending: { balanceCents: 10000, maxOverdueDays: 3, installmentCount: 1 },
      dashboard: 10000,
      row: 10000,
    },
  );
});
