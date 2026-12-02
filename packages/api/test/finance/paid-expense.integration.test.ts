import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, it } from "node:test";
import { createCaller } from "@lazuli/api";
import { db } from "@lazuli/db";
import { ADMIN, contextFor } from "../support/finance-test-support.js";

void after(() => db.$disconnect());

void it("rolls back a failed cash purchase and settles it exactly once on concurrent retries", async () => {
  const author = {
    ...ADMIN,
    id: randomUUID(),
    name: "Caixa",
    email: `caixa-${randomUUID()}@example.test`,
  };
  const finance = createCaller(contextFor(author)).finance;
  const input = {
    commandId: randomUUID(),
    supplierName: `Papelaria ${author.id}`,
    reasonText: "Papel para aula",
    competence: "2026-11",
    dueDate: "2026-11-30",
    cashPaidOn: "2026-11-27",
    amountCents: 7390,
  };
  await db.user.create({ data: author });
  try {
    // Reject the payment write for this purchase only. PostgreSQL creates the
    // payment after the expense, so a missing outer transaction would leave records.
    const constraint = `qa_cash_${input.commandId}`;
    await db.$executeRawUnsafe(`ALTER TABLE "SupplierPayment" ADD CONSTRAINT "${constraint}"
      CHECK ("createdById" <> '${author.id}'::uuid) NOT VALID`);
    try {
      await assert.rejects(finance.createExpense(input), /qa_cash_/);
      const purchases = await finance.expenses({ supplier: input.supplierName });
      const installments = await finance.payables({
        supplier: input.supplierName,
        status: "todas",
      });
      assert.equal(purchases.total, 0);
      assert.equal(installments.total, 0);
      assert.equal(await db.supplierPayment.count({ where: { createdById: author.id } }), 0);
    } finally {
      await db.$executeRawUnsafe(`ALTER TABLE "SupplierPayment" DROP CONSTRAINT "${constraint}"`);
    }

    const [first, retry] = await Promise.all([
      finance.createExpense(input),
      finance.createExpense(input),
    ]);
    assert.deepEqual(retry, first);
    assert.deepEqual(await finance.createExpense(input), first);
    await assert.rejects(
      finance.createExpense({ ...input, cashPaidOn: "2026-11-28" }),
      /outros dados/,
    );
    const other = createCaller(contextFor(ADMIN)).finance;
    await assert.rejects(other.createExpense(input), /outros dados/);

    const expenses = await finance.expenses({ supplier: input.supplierName });
    assert.deepEqual(
      expenses.rows.map((row) => [row.id, row.amountCents, row.author]),
      [[first.id, 7390, author.name]],
    );
    const outstanding = await finance.payables({ supplier: input.supplierName });
    assert.equal(outstanding.total, 0);
    const paid = await finance.payables({ expenseId: first.id, status: "quitadas" });
    assert.deepEqual(
      paid.rows.map((row) => [row.amountCents, row.openCents]),
      [[7390, 0]],
    );
    const [installment] = paid.rows;
    const history = await finance.supplierPaymentHistory({ installmentId: installment!.id });
    assert.deepEqual(
      history.map(({ paidOn, method, author, totalCents, allocations }) => [
        paidOn,
        method,
        author,
        totalCents,
        allocations.map((allocation) => [allocation.installmentId, allocation.amountCents]),
      ]),
      [["2026-11-27", "Dinheiro", "Caixa", 7390, [[installment!.id, 7390]]]],
    );
    assert.equal(
      await db.supplierPayment.count({ where: { supplier: { name: input.supplierName } } }),
      1,
    );
  } finally {
    await db.supplierPaymentAllocation.deleteMany({
      where: { payment: { createdById: author.id } },
    });
    await db.supplierPayment.deleteMany({ where: { createdById: author.id } });
    await db.payableInstallment.deleteMany({ where: { expense: { createdById: author.id } } });
    await db.expense.deleteMany({ where: { createdById: author.id } });
    await db.supplier.deleteMany({ where: { name: input.supplierName } });
    await db.user.delete({ where: { id: author.id } });
  }
});
