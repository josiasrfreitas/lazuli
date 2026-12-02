import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, it } from "node:test";
import { db } from "@lazuli/db";
import { createCaller } from "@lazuli/api";
import { ADMIN, contextFor } from "../support/finance-test-support.js";
import type { SupplierPaymentInput } from "@lazuli/validators";

void after(() => db.$disconnect());

void it("records one partial and one grouped payment, rejecting conflicting allocations atomically", async () => {
  const id = randomUUID();
  const staffUser = { ...ADMIN, id, email: `payment-${id}@example.test` };
  const recorder = {
    ...ADMIN,
    id: randomUUID(),
    name: "Responsável pelo pagamento",
    email: `author-${id}@example.test`,
  };
  const purchases = createCaller(contextFor(staffUser)).finance;
  const finance = createCaller(contextFor(recorder)).finance;
  const input = {
    supplierName: `Oficina ${id}`,
    reasonText: "Reparo",
    competence: "2026-10",
    dueDate: "2026-11-20",
    amountCents: 100000,
  };
  await db.user.createMany({ data: [staffUser, recorder] });
  try {
    const { id: first } = await purchases.createExpense(input);
    const { id: second } = await purchases.createExpense({
      ...input,
      reasonText: "Entrega",
      amountCents: 5000,
      dueDate: "2026-11-21",
    });
    const { id: other } = await purchases.createExpense({
      ...input,
      supplierName: `Gráfica ${id}`,
    });
    const installment = async (expenseId: string) =>
      (await finance.payables({ expenseId })).rows[0]!.id;
    const a = await installment(first),
      b = await installment(second),
      c = await installment(other);
    const partial: SupplierPaymentInput = {
      paymentId: randomUUID(),
      method: "CASH",
      paidOn: "2026-11-22",
      allocations: [{ installmentId: a, amountCents: 40000 }],
    };
    const result = await Promise.all([
      finance.recordSupplierPayment(partial),
      finance.recordSupplierPayment(partial),
    ]);
    assert.deepEqual(result, [{ id: partial.paymentId }, { id: partial.paymentId }]);
    assert.equal((await finance.payables({ expenseId: first })).rows[0]?.openCents, 60000);
    await assert.rejects(
      finance.recordSupplierPayment({ ...partial, method: "PIX" }),
      /outros dados/,
    );

    const grouped: SupplierPaymentInput = {
      paymentId: randomUUID(),
      paidOn: "2026-11-23",
      method: "PIX",
      allocations: [
        { installmentId: b, amountCents: 5000 },
        { installmentId: a, amountCents: 60000 },
      ],
    };
    for (const [last, pattern] of [
      [{ installmentId: c, amountCents: 1 }, /mesmo fornecedor/],
      [{ installmentId: a, amountCents: 60001 }, /excede o saldo/],
      [{ installmentId: b, amountCents: 1 }, /única vez/],
    ] as const) {
      await assert.rejects(
        finance.recordSupplierPayment({ ...grouped, allocations: [grouped.allocations[0]!, last] }),
        pattern,
      );
    }
    assert.equal((await finance.payables({ expenseId: second })).rows[0]?.openCents, 5000);
    const competingId = randomUUID();
    const race = await Promise.allSettled([
      finance.recordSupplierPayment(grouped),
      finance.recordSupplierPayment({
        ...grouped,
        paymentId: competingId,
        allocations: [grouped.allocations[1]!, grouped.allocations[0]!],
      }),
    ]);
    assert.deepEqual(race.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
    const rejected = race.find((r) => r.status === "rejected");
    assert.match(String(rejected?.reason), /excede o saldo/);
    const winner = race.find((r) => r.status === "fulfilled")!.value;
    assert.deepEqual(
      await finance.recordSupplierPayment({ ...grouped, paymentId: winner.id }),
      winner,
    );
    assert.equal((await finance.payables({ supplier: input.supplierName })).total, 0);
    assert.deepEqual(
      (await finance.payables({ supplier: input.supplierName, status: "quitadas" })).rows.map(
        (r) => [r.id, r.openCents],
      ),
      [
        [a, 0],
        [b, 0],
      ],
    );
    const groupHistory = {
      proof: null,
      id: winner.id,
      paidOn: "2026-11-23",
      method: "Pix",
      author: recorder.name,
      totalCents: 65000,
      allocations: [
        { installmentId: a, amountCents: 60000, dueDate: "2026-11-20", reason: "Reparo" },
        { installmentId: b, amountCents: 5000, dueDate: "2026-11-21", reason: "Entrega" },
      ],
    };
    assert.deepEqual(await finance.supplierPaymentHistory({ installmentId: a }), [
      groupHistory,
      {
        proof: null,
        id: partial.paymentId,
        paidOn: "2026-11-22",
        method: "Dinheiro",
        author: recorder.name,
        totalCents: 40000,
        allocations: [
          { installmentId: a, amountCents: 40000, dueDate: "2026-11-20", reason: "Reparo" },
        ],
      },
    ]);
    assert.deepEqual(await finance.supplierPaymentHistory({ installmentId: b }), [groupHistory]);
  } finally {
    await db.supplierPaymentAllocation.deleteMany({
      where: { payment: { createdById: recorder.id } },
    });
    await db.supplierPayment.deleteMany({ where: { createdById: recorder.id } });
    await db.payableInstallment.deleteMany({ where: { expense: { createdById: id } } });
    await db.expense.deleteMany({ where: { createdById: id } });
    await db.supplier.deleteMany({
      where: { name: { in: [input.supplierName, `Gráfica ${id}`] } },
    });
    await db.user.deleteMany({ where: { id: { in: [id, recorder.id] } } });
  }
});
