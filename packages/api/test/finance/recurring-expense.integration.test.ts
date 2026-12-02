import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, it } from "node:test";
import { db } from "@lazuli/db";
import { createCaller } from "@lazuli/api";
import { ADMIN, contextFor } from "../support/finance-test-support.js";

void after(() => db.$disconnect());

void it("persists one monthly rule per confirmation and one payable per competence", async () => {
  const id = randomUUID();
  const user = { ...ADMIN, id, email: `rent-${id}@example.test` };
  const finance = createCaller(contextFor(user)).finance;
  const input = {
    commandId: randomUUID(),
    supplierName: `Locadora ${id}`,
    reasonText: "Aluguel",
    amountCents: 217049,
    competence: "2026-11",
    dueDate: "2026-12-10",
    recurrence: { startsOn: "2026-11-01", endsOn: null },
  };
  await db.user.create({ data: user });
  try {
    const [first, retry] = await Promise.all([
      finance.createExpense(input),
      finance.createExpense(input),
    ]);
    assert.equal(first.id, retry.id);
    const fixed = { ...input, recurrence: { ...input.recurrence, endsOn: "2027-11-30" } };
    await assert.rejects(finance.createExpense(fixed), /outros dados/);
    await assert.rejects(
      finance.createExpense({ ...input, installmentCount: 2 }),
      /condições mensais/,
    );
    await assert.rejects(
      finance.createExpense({
        ...input,
        recurrence: { ...input.recurrence, endsOn: "2026-10-31" },
      }),
      /fim da vigência/,
    );
    const second = await finance.createExpense({ ...fixed, commandId: randomUUID() });
    const rules = await finance.expenses({ supplier: input.supplierName });
    assert.equal(rules.total, 2);
    assert.deepEqual(
      rules.rows.map((row) => [row.id, row.amountCents, row.recurrence]),
      [
        [second.id, 217049, fixed.recurrence],
        [first.id, 217049, input.recurrence],
      ],
    );
    const initial = await finance.payables({ expenseId: first.id, pageSize: 25 });
    assert.equal(initial.total, 12);
    assert.deepEqual(
      initial.rows.map((row) => [row.amountCents, row.openCents]),
      Array.from({ length: 12 }, () => [217049, 217049]),
    );
    assert.deepEqual(
      [
        initial.rows[0]?.competence,
        initial.rows[0]?.dueDate,
        initial.rows.at(-1)?.competence,
        initial.rows.at(-1)?.dueDate,
      ],
      ["2026-11-01", "2026-12-10", "2027-10-01", "2027-11-10"],
    );
    const bounded = await finance.payables({ expenseId: second.id, pageSize: 25 });
    assert.equal(bounded.total, 13);
    assert.equal(bounded.rows.at(-1)?.dueDate, "2027-12-10");
    await assert.rejects(
      db.payableInstallment.create({
        data: {
          expenseId: first.id,
          dueDate: new Date("2026-12-11"),
          occurrenceCompetence: new Date("2026-11-01"),
          amountCents: 1,
        },
      }),
      { code: "P2002" },
    );

    const installmentId = initial.rows[0]!.id;
    await finance.recordSupplierPayment({
      paymentId: randomUUID(),
      method: "PIX",
      paidOn: "2026-12-02",
      allocations: [{ installmentId, amountCents: 217049 }],
    });
    const open = await finance.payables({ expenseId: first.id, status: "abertas" });
    assert.equal(open.total, 11);
    const paid = await finance.payables({ expenseId: first.id, status: "quitadas" });
    assert.deepEqual(
      paid.rows.map((row) => [row.id, row.competence, row.openCents, row.hasPaymentHistory]),
      [[installmentId, "2026-11-01", 0, true]],
    );
    const history = await finance.supplierPaymentHistory({ installmentId });
    assert.deepEqual(
      history.map((row) => [row.method, row.totalCents, row.paidOn]),
      [["Pix", 217049, "2026-12-02"]],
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

void it("keeps the fixed monthly amount when every selected installment already has a payment", async () => {
  const id = randomUUID();
  const user = { ...ADMIN, id, email: `fixed-rent-${id}@example.test` };
  const finance = createCaller(contextFor(user)).finance;
  const supplierName = `Locadora ${id}`;
  await db.user.create({ data: user });
  try {
    const { id: expenseId } = await finance.createExpense({
      supplierName,
      reasonText: "Aluguel",
      amountCents: 10000,
      competence: "2026-11",
      dueDate: "2026-12-10",
      recurrence: { startsOn: "2026-11-01", endsOn: "2026-11-30" },
    });
    const { rows: installments } = await finance.payables({ expenseId });
    const installmentId = installments[0]!.id;
    await finance.recordSupplierPayment({
      paymentId: randomUUID(),
      method: "PIX",
      paidOn: "2026-12-02",
      allocations: [{ installmentId, amountCents: 10000 }],
    });

    await assert.rejects(
      finance.changeExpenseRecurrence({
        expenseId,
        action: "adjust",
        scope: "following",
        competence: "2026-11",
        amountCents: 13500,
      }),
      /Nenhuma parcela sem histórico de pagamento/,
    );
    const list = await finance.expenses({ supplier: supplierName });
    assert.deepEqual(
      list.rows.map(({ amountCents }) => amountCents),
      [10000],
    );
    const settled = await finance.payables({ expenseId, status: "quitadas" });
    assert.deepEqual(
      settled.rows.map(({ id: payableId, amountCents, openCents }) => [
        payableId,
        amountCents,
        openCents,
      ]),
      [[installmentId, 10000, 0]],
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
