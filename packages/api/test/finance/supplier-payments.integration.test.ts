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
    const installment = async (expenseId: string): Promise<string> => {
      const purchasePayables = await finance.payables({ expenseId });
      return purchasePayables.rows[0]!.id;
    };
    const firstInstallment = await installment(first),
      secondInstallment = await installment(second),
      otherInstallment = await installment(other);
    const partial: SupplierPaymentInput = {
      paymentId: randomUUID(),
      method: "CASH",
      paidOn: "2026-11-22",
      allocations: [{ installmentId: firstInstallment, amountCents: 40000 }],
    };
    const result = await Promise.all([
      finance.recordSupplierPayment(partial),
      finance.recordSupplierPayment(partial),
    ]);
    assert.deepEqual(result, [{ id: partial.paymentId }, { id: partial.paymentId }]);
    const partialPayables = await finance.payables({ expenseId: first });
    assert.equal(partialPayables.rows[0]?.openCents, 60000);
    await assert.rejects(
      finance.recordSupplierPayment({ ...partial, method: "PIX" }),
      /outros dados/,
    );

    const grouped: SupplierPaymentInput = {
      paymentId: randomUUID(),
      paidOn: "2026-11-23",
      method: "PIX",
      allocations: [
        { installmentId: secondInstallment, amountCents: 5000 },
        { installmentId: firstInstallment, amountCents: 60000 },
      ],
    };
    for (const [last, pattern] of [
      [{ installmentId: otherInstallment, amountCents: 1 }, /mesmo fornecedor/],
      [{ installmentId: firstInstallment, amountCents: 60001 }, /excede o saldo/],
      [{ installmentId: secondInstallment, amountCents: 1 }, /única vez/],
    ] as const) {
      await assert.rejects(
        finance.recordSupplierPayment({ ...grouped, allocations: [grouped.allocations[0]!, last] }),
        pattern,
      );
    }
    const secondPayables = await finance.payables({ expenseId: second });
    assert.equal(secondPayables.rows[0]?.openCents, 5000);
    const competingId = randomUUID();
    const race = await Promise.allSettled([
      finance.recordSupplierPayment(grouped),
      finance.recordSupplierPayment({
        ...grouped,
        paymentId: competingId,
        allocations: [grouped.allocations[1]!, grouped.allocations[0]!],
      }),
    ]);
    assert.deepEqual(race.map((entry) => entry.status).toSorted(), ["fulfilled", "rejected"]);
    const rejected = race.find((entry) => entry.status === "rejected");
    assert.match(String(rejected?.reason), /excede o saldo/);
    const winner = race.find((entry) => entry.status === "fulfilled")!.value;
    assert.deepEqual(
      await finance.recordSupplierPayment({ ...grouped, paymentId: winner.id }),
      winner,
    );
    const remainingPayables = await finance.payables({ supplier: input.supplierName });
    assert.equal(remainingPayables.total, 0);
    const settledPayables = await finance.payables({
      supplier: input.supplierName,
      status: "quitadas",
    });
    assert.deepEqual(
      settledPayables.rows.map((entry) => [entry.id, entry.openCents]),
      [
        [firstInstallment, 0],
        [secondInstallment, 0],
      ],
    );
    const groupHistory = {
      reversal: null,
      proof: null,
      id: winner.id,
      paidOn: "2026-11-23",
      method: "Pix",
      author: recorder.name,
      totalCents: 65000,
      allocations: [
        {
          installmentId: firstInstallment,
          amountCents: 60000,
          dueDate: "2026-11-20",
          reason: "Reparo",
        },
        {
          installmentId: secondInstallment,
          amountCents: 5000,
          dueDate: "2026-11-21",
          reason: "Entrega",
        },
      ],
    };
    assert.deepEqual(await finance.supplierPaymentHistory({ installmentId: firstInstallment }), [
      groupHistory,
      {
        reversal: null,
        proof: null,
        id: partial.paymentId,
        paidOn: "2026-11-22",
        method: "Dinheiro",
        author: recorder.name,
        totalCents: 40000,
        allocations: [
          {
            installmentId: firstInstallment,
            amountCents: 40000,
            dueDate: "2026-11-20",
            reason: "Reparo",
          },
        ],
      },
    ]);
    assert.deepEqual(await finance.supplierPaymentHistory({ installmentId: secondInstallment }), [
      groupHistory,
    ]);
    const reversal = { paymentId: winner.id, reason: "Pagamento incorreto" };
    const reversing = createCaller(contextFor(staffUser, new Date("2026-11-25T01:30:00Z"))).finance;
    const [saved, concurrent] = await Promise.all([
      reversing.reverseSupplierPayment(reversal),
      reversing.reverseSupplierPayment(reversal),
    ]);
    assert.deepEqual(concurrent, saved);
    assert.deepEqual(await reversing.reverseSupplierPayment(reversal), saved);
    await assert.rejects(
      reversing.reverseSupplierPayment({ ...reversal, reason: "Outro motivo" }),
      /já foi desfeito/,
    );
    await assert.rejects(finance.reverseSupplierPayment(reversal), /já foi desfeito/);
    assert.equal(await db.supplierPaymentReversal.count({ where: { paymentId: winner.id } }), 1);
    const reopened = await finance.payables({ supplier: input.supplierName, status: "abertas" });
    assert.deepEqual(
      reopened.rows.map((row) => [row.id, row.openCents, row.hasPaymentHistory]),
      [
        [firstInstallment, 60000, true],
        [secondInstallment, 5000, true],
      ],
    );
    const reversedPix = {
      ...groupHistory,
      reversal: { reason: reversal.reason, author: staffUser.name, occurredOn: "2026-11-24" },
    };
    assert.deepEqual(await finance.supplierPaymentHistory({ installmentId: secondInstallment }), [
      reversedPix,
    ]);
    const [pix, cash] = await finance.supplierPaymentHistory({ installmentId: firstInstallment });
    assert.deepEqual(pix, reversedPix);
    assert.equal(cash?.id, partial.paymentId);
    assert.equal(cash?.reversal, null);
  } finally {
    await db.supplierPaymentReversal.deleteMany({ where: { createdById: id } });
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
