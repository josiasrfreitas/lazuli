import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, it } from "node:test";
import { db } from "@lazuli/db";
import { createCaller } from "@lazuli/api";
import { ADMIN, contextFor } from "../support/finance-test-support.js";

void after(() => db.$disconnect());
const lastInstant = new Date("2092-02-01T02:59:59.999Z");
const period = { from: "2092-01", to: "2092-02" };

void it("reconciles scheduled installments, active payments, categories, aging and received revenue", async () => {
  const id = randomUUID();
  const owner = {
    ...ADMIN,
    id,
    email: `expense-${id}@example.test`,
  };
  const finance = createCaller(contextFor(owner, new Date("2092-02-02T02:59:59.999Z"))).finance;
  const before = await finance.payablesPosition();
  const supplier = "Fornecedor " + id;
  await db.user.create({ data: owner });
  try {
    const vendor = await db.supplier.create({ data: { name: supplier } });
    const reason = await db.expenseReason.create({
      data: { id, name: "Material", normalizedName: id },
    });
    const common = { supplierId: vendor.id, createdById: id };
    const purchase = {
      ...common,
      createdAt: lastInstant,
      reasonText: "Texto livre",
      competence: new Date("2092-01-01"),
    };
    const plan = await db.expense.create({
      data: {
        ...purchase,
        reasonId: reason.id,
        amountCents: 600,
        installments: {
          create: [
            { dueDate: new Date("2092-01-31"), amountCents: 300 },
            { dueDate: new Date("2092-02-08"), amountCents: 300 },
          ],
        },
      },
      include: { installments: { orderBy: { dueDate: "asc" } } },
    });
    for (const deletedAt of [null, lastInstant]) {
      await db.expense.create({
        data: {
          ...purchase,
          deletedAt,
          amountCents: 200,
          installments: { create: { dueDate: new Date("2092-02-09"), amountCents: 200 } },
        },
      });
    }
    for (const reversed of [true, false]) {
      await db.supplierPayment.create({
        data: {
          ...common,
          paidOn: new Date("2092-02-01"),
          method: "PIX",
          allocations: { create: { installmentId: plan.installments[0]!.id, amountCents: 100 } },
          ...(reversed && {
            reversal: {
              create: { createdById: id, occurredOn: new Date("2092-02-01"), reason: "Teste" },
            },
          }),
        },
      });
    }
    await db.payer.create({ data: { id, name: supplier } });
    await db.paymentEntry.create({
      data: { payerId: id, method: "PIX", amountCents: 900, date: new Date("2092-02-01") },
    });
    for (const size of [12, 24] as const) {
      const series = await finance.moneySeries({ months: size });
      assert.equal(series.closed.length, size - 1);
      assert.equal(series.current.month, "2092-02");
      assert.equal(series.current.paidCents, 100);
      assert.equal(series.current.receivedCents, 900);
      assert.equal(series.previousThrough, "2092-01-01");
      assert.equal(series.closed.at(-1)?.hasExpenses, true);
      assert.equal(series.closed[0]?.hasExpenses, false);
    }
    const months = await finance.expenseMonths({ year: 2092 });
    assert.equal(months.length, 12);
    assert.deepEqual(months.slice(0, 3), [
      { month: "2092-01", dueCents: 300, paidCents: 0 },
      { month: "2092-02", dueCents: 500, paidCents: 100 },
      { month: "2092-03", dueCents: 0, paidCents: 0 },
    ]);
    assert.deepEqual(await finance.expenseCategories(period), [
      { category: "Material", dueCents: 600, share: 75 },
      { category: "Sem categoria", dueCents: 200, share: 25 },
    ]);
    assert.deepEqual(await finance.largestExpenses(period), [
      { category: "Material", supplier, dueCents: 600 },
      { category: "Sem categoria", supplier, dueCents: 200 },
    ]);
    const empty = { from: "2092-03", to: "2092-03" };
    assert.deepEqual(await finance.expenseCategories(empty), []);
    assert.deepEqual(await finance.largestExpenses(empty), []);
    const position = await finance.payablesPosition();
    const upcoming = await finance.upcoming();
    assert.equal(upcoming.days7.payableCents, 300);
    assert.equal(upcoming.days30.payableCents, 500);
    assert.deepEqual(
      position.map(({ band, openCents }, index) => [band, openCents - before.at(index)!.openCents]),
      [
        ["Em aberto", 700],
        ["Hoje", 0],
        ["Próximos 7 dias", 300],
        ["Próximos 30 dias", 500],
        ["1–30 dias em atraso", 200],
        ["31–60 dias em atraso", 0],
        ["61–90 dias em atraso", 0],
        ["Mais de 90 dias em atraso", 0],
      ],
    );
    // The fixed clock is still February 1 in São Paulo. Populate the other aging bands.
    await db.expense.create({
      data: {
        ...purchase,
        amountCents: 150,
        installments: {
          create: ["2092-02-01", "2092-03-02", "2092-01-01", "2091-12-02", "2091-11-02"].map(
            (date, index) => ({ dueDate: new Date(date), amountCents: (index + 1) * 10 }),
          ),
        },
      },
    });
    const expanded = await finance.payablesPosition();
    assert.deepEqual(
      expanded.map((row, index) => row.openCents - position.at(index)!.openCents),
      [150, 10, 0, 20, 0, 30, 40, 50],
    );
    const cash = await finance.expenseRevenue({ year: 2092 });
    assert.deepEqual(cash[1], { month: "2092-02", paidCents: 100, receivedCents: 900 });
    assert.deepEqual(cash[2], { month: "2092-03", paidCents: 0, receivedCents: 0 });
  } finally {
    await db.paymentEntry.deleteMany({ where: { payerId: id } });
    await db.payer.deleteMany({ where: { id } });
    await db.supplierPaymentReversal.deleteMany({ where: { createdById: id } });
    await db.supplierPaymentAllocation.deleteMany({ where: { payment: { createdById: id } } });
    await db.supplierPayment.deleteMany({ where: { createdById: id } });
    await db.payableInstallment.deleteMany({ where: { expense: { createdById: id } } });
    await db.expense.deleteMany({ where: { createdById: id } });
    await db.expenseReason.deleteMany({ where: { id } });
    await db.supplier.deleteMany({ where: { name: supplier } });
    await db.user.delete({ where: { id } });
  }
});
