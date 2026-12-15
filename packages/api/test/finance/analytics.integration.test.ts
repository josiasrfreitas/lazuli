import { createCaller } from "@lazuli/api";
import { contextFor } from "../support/finance-test-support.js";
import assert from "node:assert/strict";
import { it } from "node:test";
import { db } from "@lazuli/db";
import { finance } from "../../src/finance/index.js";
import { ADMIN, ensureAdminUser } from "../support/finance-test-support.js";
import {
  createInstallmentOrder,
  cleanInstallmentsTestData,
} from "../support/finance-installments-test-support.js";

void it("separates payment date from due month and reconciles partial, waived and cancelled balances", async () => {
  await ensureAdminUser();
  try {
    const fixture = await createInstallmentOrder({
      installmentCount: 4,
      dueDate: "2094-01-31",
      amountCents: 10_000,
    });
    const [partial, waived, deleted, future] = fixture.installmentIds;
    assert.ok(partial && waived && deleted && future);
    await db.installment.update({
      where: { id: waived },
      data: { waivedAt: new Date(), waivedReason: "Isenção de teste" },
    });
    await db.installment.update({ where: { id: deleted }, data: { deletedAt: new Date() } });
    await db.installment.update({
      where: { id: future },
      data: { dueDate: new Date("2094-03-10") },
    });
    await db.installmentAdjustment.create({
      data: { installmentId: partial, type: "DISCOUNT", amountCents: -1000, reason: "Acordo" },
    });
    const payment = await db.paymentEntry.create({
      data: {
        payerId: fixture.payerId,
        date: new Date("2094-02-01"),
        amountCents: 5000,
        method: "PIX",
      },
    });
    await db.paymentAllocation.create({
      data: { paymentEntryId: payment.id, installmentId: partial, amountCents: 4000 },
    });
    await db.paymentEntry.create({
      data: {
        payerId: fixture.payerId,
        date: new Date("2094-02-02"),
        amountCents: 9000,
        method: "CASH",
      },
    });
    await db.paymentEntry.create({
      data: {
        payerId: fixture.payerId,
        date: new Date("2094-01-20"),
        amountCents: 7000,
        method: "CARD",
        deletedAt: new Date(),
      },
    });
    const cancelled = await createInstallmentOrder({ dueDate: "2094-01-10" });
    await db.order.update({
      where: { id: cancelled.orderId },
      data: { cancelledAt: new Date(), cancelledReason: "Cancelamento de teste" },
    });
    const result = await finance(db, ADMIN.id).analytics({
      year: 2094,
      now: new Date("2094-02-02T02:30:00Z"),
    });
    assert.equal(result.asOf, "2094-02-01");
    assert.equal(result.months.length, 12);
    assert.equal(result.receivedCents, 5000);
    assert.equal(result.expectedCents, 19_000);
    assert.equal(result.months[0]?.receivedCents, 0);
    assert.equal(result.months[0]?.expectedCents, 9000);
    assert.equal(result.months[0]?.balanceCents, 5000);
    assert.equal(result.months[1]?.receivedCents, 5000);
    assert.equal(result.maturedCents, 9000);
    assert.equal(result.settledMaturedCents, 4000);
    assert.equal(result.overdueCents, 5000);
    assert.equal(result.overduePayers, 1);
    assert.equal(result.months[2]?.expectedCents, 10_000);
    assert.equal(result.months[2]?.balanceCents, 10_000);
    const nextYear = await finance(db, ADMIN.id).analytics({
      year: 2095,
      now: new Date("2094-02-02T02:30:00Z"),
    });
    assert.equal(nextYear.receivedCents, 0);
    assert.equal(nextYear.expectedCents, 0);
    assert.equal(nextYear.maturedCents, 0);
    assert.equal(nextYear.overdueCents, 5000);
  } finally {
    await cleanInstallmentsTestData();
    await db.$disconnect();
  }
});

void it("excludes today and overdue balances and includes the seventh and thirtieth days", async () => {
  await ensureAdminUser();
  try {
    const { installmentIds } = await createInstallmentOrder({
      dueDate: "2094-01-31",
      amountCents: 10000,
    });
    const future = installmentIds[0]!;
    const api = createCaller(contextFor(ADMIN, new Date("2094-02-02T02:30:00Z"))).finance;
    const series = await api.moneySeries({ months: 12 });
    assert.equal(series.closed.at(-1)?.maturedCents, 10000);
    const overdue = await api.upcoming();
    assert.equal(overdue.days30.receivableCents, 0);
    for (const [date, week, month] of [
      ["2094-02-01", 0, 0],
      ["2094-02-08", 10000, 10000],
      ["2094-03-03", 0, 10000],
      ["2094-03-04", 0, 0],
    ] as const) {
      await db.installment.update({ where: { id: future }, data: { dueDate: new Date(date) } });
      const window = await api.upcoming();
      assert.equal(window.days7.receivableCents, week);
      assert.equal(window.days30.receivableCents, month);
    }
  } finally {
    await cleanInstallmentsTestData();
    await db.$disconnect();
  }
});

void it("keeps the current full forecast distinct from matured face value and partially paid balances", async () => {
  await ensureAdminUser();
  try {
    const { payerId, installmentIds } = await createInstallmentOrder({
      installmentCount: 2,
      amountCents: 10000,
      dueDate: "2094-02-15",
    });
    const [today, future] = installmentIds;
    assert.ok(today && future);
    await db.installment.update({
      where: { id: future },
      data: { dueDate: new Date("2094-02-22") },
    });
    await db.paymentEntry.create({
      data: {
        payerId,
        date: new Date("2094-02-14"),
        amountCents: 5000,
        method: "PIX",
        allocations: {
          create: [
            { installmentId: today, amountCents: 3000 },
            { installmentId: future, amountCents: 2000 },
          ],
        },
      },
    });
    const before = createCaller(contextFor(ADMIN, new Date("2094-02-15T02:59:59.999Z"))).finance;
    const after = createCaller(contextFor(ADMIN, new Date("2094-02-15T03:00:00Z"))).finance;
    const yesterday = await before.moneySeries({ months: 12 });
    const series = await after.moneySeries({ months: 12 });
    assert.equal(yesterday.current.maturedCents, 0);
    assert.equal(series.current.expectedCents, 20000);
    assert.equal(series.current.maturedCents, 10000);
    assert.equal(series.current.receivedCents, 5000);
    const due = await after.upcoming();
    assert.equal(due.days7.receivableCents, 8000);
    assert.equal(due.days30.receivableCents, 8000);
  } finally {
    await cleanInstallmentsTestData();
    await db.$disconnect();
  }
});
