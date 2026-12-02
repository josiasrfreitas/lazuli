import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, it } from "node:test";
import { createCaller } from "@lazuli/api";
import { db } from "@lazuli/db";
import { extendExpenseForecast } from "../../src/finance/expense-forecast.js";

void after(() => db.$disconnect());

void it("extends monthly payables across a São Paulo month boundary and catches up once", async () => {
  const id = randomUUID();
  const user = {
    id,
    name: "Forecast",
    role: "ADMIN" as const,
    email: id + "@example.test",
    isEnabled: true,
  };
  const finance = createCaller({ db, staffUser: user }).finance;
  const input = {
    supplierName: "Forecast " + id,
    reasonText: "Serviço",
    amountCents: 18760,
    competence: "2022-12",
    dueDate: "2023-01-31",
    recurrence: { startsOn: "2022-12-15", endsOn: null },
  };
  await db.user.create({ data: user });
  try {
    const open = await finance.createExpense(input);
    const bounded = await finance.createExpense({
      ...input,
      recurrence: { ...input.recurrence, endsOn: "2023-02-15" },
    });
    const list = (): ReturnType<typeof finance.payables> =>
      finance.payables({ expenseId: open.id, status: "todas", pageSize: 25 });
    await extendExpenseForecast(db, new Date("2023-01-01T02:59:59Z"));
    const initial = await list();
    assert.equal(initial.total, 12);
    assert.equal(initial.rows.at(-1)?.competence, "2023-11-01");
    await extendExpenseForecast(db, new Date("2023-01-01T03:00:00Z"));
    const january = await list();
    assert.equal(january.total, 13);
    assert.equal(january.rows.at(-1)?.dueDate, "2024-01-31");

    const paid = january.rows[1]!;
    await finance.recordSupplierPayment({
      paymentId: randomUUID(),
      method: "PIX",
      paidOn: "2023-01-02",
      allocations: [{ installmentId: paid.id, amountCents: 18760 }],
    });
    const history = await finance.supplierPaymentHistory({ installmentId: paid.id });
    assert.equal(history.length, 1);
    const april = new Date("2023-04-01T03:00:00Z");
    await Promise.all([extendExpenseForecast(db, april), extendExpenseForecast(db, april)]);
    await extendExpenseForecast(db, april);
    const result = await list();
    assert.equal(result.total, 16);
    assert.deepEqual(
      result.rows.slice(13).map((row) => [row.competence, row.dueDate, row.openCents]),
      [
        ["2024-01-01", "2024-02-29", 18760],
        ["2024-02-01", "2024-03-31", 18760],
        ["2024-03-01", "2024-04-30", 18760],
      ],
    );
    assert.deepEqual(result.rows[0], initial.rows[0]);
    assert.deepEqual(
      result.rows.filter((row) => row.id === paid.id).map((row) => row.openCents),
      [0],
    );
    assert.deepEqual(await finance.supplierPaymentHistory({ installmentId: paid.id }), history);
    const fixed = await finance.payables({ expenseId: bounded.id, status: "todas" });
    assert.deepEqual(
      fixed.rows.map((row) => row.competence),
      ["2022-12-01", "2023-01-01", "2023-02-01"],
    );
  } finally {
    await db.supplierPaymentAllocation.deleteMany({ where: { payment: { createdById: id } } });
    await db.supplierPayment.deleteMany({ where: { createdById: id } });
    await db.payableInstallment.deleteMany({ where: { expense: { createdById: id } } });
    await db.expense.deleteMany({ where: { createdById: id } });
    await db.supplier.deleteMany({ where: { name: input.supplierName } });
    await db.user.delete({ where: { id } });
  }
});

void it("applies monthly edits and preserves payment history when a forecast is shortened", async () => {
  const id = randomUUID();
  const supplierName = "Revisão " + id;
  const staffUser = {
    id,
    name: "Caixa",
    role: "ADMIN" as const,
    email: id + "@example.test",
    isEnabled: true,
  };
  const finance = createCaller({ db, staffUser }).finance;
  await db.user.create({ data: staffUser });
  try {
    const { id: expenseId } = await finance.createExpense({
      supplierName,
      reasonText: "Aluguel",
      amountCents: 10000,
      competence: "2026-07",
      dueDate: "2026-08-10",
      recurrence: { startsOn: "2026-07-15", endsOn: null },
    });
    const list = (): ReturnType<typeof finance.payables> =>
      finance.payables({ expenseId, pageSize: 25 });
    const adjustment = {
      action: "adjust" as const,
      expenseId,
      competence: "2026-09",
      amountCents: 12000,
    };
    await finance.changeExpenseRecurrence({ ...adjustment, scope: "month" });
    const single = await list();
    assert.deepEqual(
      single.rows.slice(1, 4).map((row) => [row.competence, row.amountCents]),
      [
        ["2026-08-01", 10000],
        ["2026-09-01", 12000],
        ["2026-10-01", 10000],
      ],
    );
    await Promise.all([
      finance.changeExpenseRecurrence({ ...adjustment, amountCents: 13500, scope: "following" }),
      extendExpenseForecast(db, new Date("2026-08-01T03:00:00Z")),
    ]);
    const { rows: adjusted } = await list();
    assert.equal(adjusted.at(-1)?.competence, "2027-07-01");
    assert.deepEqual(
      adjusted.map((row) => row.openCents),
      [10000, 10000, ...Array.from({ length: 11 }, () => 13500)],
    );
    const partial = adjusted[3]!;
    const paid = adjusted[4]!;
    await finance.recordSupplierPayment({
      paymentId: randomUUID(),
      paidOn: "2026-11-10",
      method: "PIX",
      allocations: [
        { installmentId: partial.id, amountCents: 3500 },
        { installmentId: paid.id, amountCents: 13500 },
      ],
    });
    const history = (installmentId: string): ReturnType<typeof finance.supplierPaymentHistory> =>
      finance.supplierPaymentHistory({ installmentId });
    const before = await Promise.all([history(partial.id), history(paid.id)]);
    assert.equal(before[0][0]?.totalCents, 17000);
    const september = new Date("2026-09-01T03:00:00Z");
    await Promise.all([
      finance.changeExpenseRecurrence({ expenseId, action: "end", competence: "2026-08" }),
      extendExpenseForecast(db, september),
    ]);
    await extendExpenseForecast(db, september);
    const closed = await list();
    assert.deepEqual(
      closed.rows.map((row) => [row.competence, row.amountCents, row.openCents]),
      [
        ["2026-07-01", 10000, 10000],
        ["2026-08-01", 10000, 10000],
        ["2026-10-01", 13500, 10000],
        ["2026-11-01", 13500, 0],
      ],
    );
    assert.deepEqual(await Promise.all([history(partial.id), history(paid.id)]), before);
    await assert.rejects(
      finance.changeExpenseRecurrence({ ...adjustment, competence: "2026-10", scope: "following" }),
      /vigência/,
    );
  } finally {
    await db.supplierPaymentAllocation.deleteMany({ where: { payment: { createdById: id } } });
    await db.supplierPayment.deleteMany({ where: { createdById: id } });
    await db.payableInstallment.deleteMany({ where: { expense: { createdById: id } } });
    await db.expense.deleteMany({ where: { createdById: id } });
    await db.supplier.deleteMany({ where: { name: supplierName } });
    await db.user.delete({ where: { id } });
  }
});
