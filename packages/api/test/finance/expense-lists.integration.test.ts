import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, it } from "node:test";
import { db } from "@lazuli/db";
import { createCaller } from "@lazuli/api";
import { ADMIN, contextFor } from "../support/finance-test-support.js";

void after(() => db.$disconnect());

void it("filters before counting, ordering and paging purchases and due dates", async () => {
  const id = randomUUID();
  const staffUser = { ...ADMIN, id, email: `expense-${id}@example.test` };
  const finance = createCaller(contextFor(staffUser)).finance;
  const supplier = `Zeta ${id}`;
  const secondSupplier = `Alfa ${id}`;
  const reason = `Avulso ${id}`;
  await db.user.create({ data: staffUser });
  try {
    const names = [supplier, secondSupplier];
    const vendors = await Promise.all(names.map((name) => db.supplier.create({ data: { name } })));
    const purchases = [];
    for (let day = 1; day <= 14; day++) {
      const date = new Date(Date.UTC(2026, 9, day));
      purchases.push(
        await db.expense.create({
          data: {
            supplierId: vendors[day === 12 ? 1 : 0]!.id,
            createdById: id,
            reasonText: day === 13 ? "Outro motivo" : reason,
            createdAt: date,
            deletedAt: day === 14 ? date : null,
            competence: new Date(Date.UTC(2026, 12 - day, 1)),
            amountCents: 1000,
            installments: { create: { amountCents: 1000, dueDate: date } },
          },
        }),
      );
    }
    const filters = { supplier, reason, pageSize: 10 };
    const recent = await finance.expenses(filters);
    assert.equal(recent.total, 11);
    assert.equal(recent.pageCount, 2);
    assert.deepEqual(
      recent.rows.map((row) => row.id),
      purchases
        .slice(1, 11)
        .reverse()
        .map((row) => row.id),
    );
    assert.deepEqual(
      (await finance.expenses({ ...filters, page: 2 })).rows.map((row) => row.id),
      [purchases[0]!.id],
    );
    assert.deepEqual(
      (await finance.expenses({ ...filters, sort: "antigas", page: 99 })).rows.map((row) => row.id),
      [purchases[10]!.id],
    );
    assert.equal(
      (await finance.expenses({ reason, sort: "fornecedor" })).rows[0]?.supplier,
      secondSupplier,
    );
    assert.equal(
      (await finance.expenses({ reason, sort: "competencia" })).rows[0]?.id,
      purchases[11]!.id,
    );
    assert.equal(
      (await finance.expenses({ supplier: secondSupplier, reason: "Outro motivo" })).total,
      0,
    );
    assert.deepEqual((await finance.expenseFilterOptions({ field: "reason", query: id })).names, [
      reason,
    ]);
    assert.deepEqual((await finance.expenseFilterOptions({ field: "supplier", query: id })).names, [
      secondSupplier,
      supplier,
    ]);
    const payables = await finance.payables({ ...filters, page: 2 });
    assert.equal(payables.total, 11);
    assert.deepEqual(
      payables.rows.map((row) => row.dueDate),
      ["2026-10-11"],
    );
    const period = { ...filters, dueFrom: "2026-10-09", dueTo: "2026-10-10" };
    assert.deepEqual(
      (await finance.payables({ ...period, sort: "vencimento-desc" })).rows.map(
        (row) => row.dueDate,
      ),
      ["2026-10-10", "2026-10-09"],
    );

    const expenseId = purchases[8]!.id;
    const [installment] = (await finance.payables({ expenseId })).rows;
    await finance.recordSupplierPayment({
      paymentId: randomUUID(),
      method: "PIX",
      paidOn: "2026-10-10",
      allocations: [{ installmentId: installment!.id, amountCents: 1000 }],
    });
    const openPage = await finance.payables({ ...filters, page: 2 });
    assert.deepEqual([openPage.total, openPage.pageCount, openPage.page], [10, 1, 1]);
    assert.equal((await finance.payables(period)).total, 1);
    assert.equal((await finance.payables({ ...period, status: "todas" })).total, 2);
    assert.deepEqual(
      (await finance.payables({ ...period, status: "quitadas" })).rows.map((row) => row.dueDate),
      ["2026-10-09"],
    );
    assert.deepEqual(
      (await finance.payables({ expenseId })).rows.map((row) => row.openCents),
      [0],
    );
  } finally {
    await db.supplierPaymentAllocation.deleteMany({ where: { payment: { createdById: id } } });
    await db.supplierPayment.deleteMany({ where: { createdById: id } });
    await db.payableInstallment.deleteMany({ where: { expense: { createdById: id } } });
    await db.expense.deleteMany({ where: { createdById: id } });
    await db.supplier.deleteMany({ where: { name: { in: [supplier, secondSupplier] } } });
    await db.user.delete({ where: { id } });
  }
});
