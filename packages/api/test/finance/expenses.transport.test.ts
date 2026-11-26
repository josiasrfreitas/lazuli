import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, it } from "node:test";
import { db } from "@lazuli/db";
import { ADMIN, callHttpMutation, contextFor } from "../support/finance-test-support.js";
import { createCaller } from "@lazuli/api";

void after(() => db.$disconnect());

void it("records a one-off bill and its due date for the session author, reusing the supplier", async () => {
  const id = randomUUID();
  const staffUser = { ...ADMIN, id, email: `expense-${id}@example.test` };
  const input = {
    supplierName: `Fornecedor ${id}`,
    reasonText: "Energia elétrica",
    amountCents: 18000,
    competence: "2026-10",
    dueDate: "2026-11-10",
  };
  const create = (body: typeof input & { createdById?: string }): Promise<Response> =>
    callHttpMutation({ path: "finance.createExpense", body, staffUser });
  await db.user.create({ data: staffUser });
  try {
    const anonymous = await callHttpMutation({
      path: "finance.createExpense",
      body: input,
      staffUser: null,
    });
    assert.equal(anonymous.status, 401);
    for (const invalid of [
      { ...input, createdById: randomUUID() },
      { ...input, dueDate: "2026-02-31" },
      { ...input, amountCents: 1.5 },
    ]) {
      const response = await create(invalid);
      assert.equal(response.status, 400);
    }
    const responses = await Promise.all([
      create(input),
      create({ ...input, dueDate: "2026-11-09" }),
    ]);
    for (const response of responses) assert.equal(response.status, 200);
    const caller = createCaller(contextFor(staffUser)).finance;
    const allExpenses = await caller.expenses();
    const expenses = allExpenses.filter((row) => row.supplier === input.supplierName);
    assert.equal(expenses.length, 2);
    assert.ok(expenses[0]!.createdAt >= expenses[1]!.createdAt);
    const allInstallments = await caller.payables({});
    const installments = allInstallments.filter((row) => row.supplier === input.supplierName);
    assert.deepEqual(
      installments.map((row) => row.dueDate),
      ["2026-11-09", "2026-11-10"],
    );
    const { result } = (await responses[0].json()) as {
      result: { data: { json: { id: string } } };
    };
    const expenseId = result.data.json.id;
    assert.deepEqual(await caller.payables({ expenseId }), [installments[1]]);
    assert.equal(installments[1]!.openCents, 18000);
    const record = await db.expense.findUniqueOrThrow({
      where: { id: expenseId },
      include: { installments: true },
    });
    assert.equal(record.competence.toISOString().slice(0, 10), "2026-10-01");
    assert.equal(record.createdById, id);
    assert.equal(record.installments.length, 1);
    assert.equal(await db.supplier.count({ where: { name: input.supplierName } }), 1);
  } finally {
    await db.payableInstallment.deleteMany({ where: { expense: { createdById: id } } });
    await db.expense.deleteMany({ where: { createdById: id } });
    await db.supplier.deleteMany({ where: { name: input.supplierName } });
    await db.user.delete({ where: { id } });
  }
});
