import assert from "node:assert/strict";
import { after, it } from "node:test";
import { db } from "@lazuli/db";
import { quoteSettlement } from "@lazuli/domain";
import { forecastQuery, forecastBalance } from "../../src/finance/internal/installments-query.js";
import { receivablesSnapshot } from "../../src/finance/internal/ledger-read.js";
import { moneySeries } from "../../src/finance/internal/money-series.js";
import { upcoming } from "../../src/finance/internal/upcoming.js";
import { readAnalytics } from "../../src/finance/internal/analytics.js";
import { ADMIN, ensureAdminUser } from "../support/finance-test-support.js";

type Scenario = {
  rate?: number | null;
  paid?: number;
  kind?: "TUITION" | "OTHER" | "MATERIAL" | "ENROLLMENT_FEE";
  contractual?: boolean;
  scholarship?: boolean;
  fixed?: boolean;
  rescheduled?: boolean;
  charges?: boolean;
};
const scenarios: Scenario[] = [
  { rate: 50 }, // Half a cent rounds up.
  { paid: 2000 },
  { paid: 8001 }, // Already at the discounted price without a recorded grant.
  { fixed: true },
  { rescheduled: true },
  { kind: "MATERIAL" },
  { kind: "OTHER", contractual: false },
  { kind: "ENROLLMENT_FEE" },
  { contractual: false },
  { scholarship: true },
  { paid: 10001 },
  { charges: true },
  { rate: null },
  ...Array.from({ length: 64 }, (_, i) => ({ rate: i * 0.7319 })),
];

void after(() => db.$disconnect());
void it("matches settlement to the cent across rates, agreements, partial receipts and non-tuition orders", async () => {
  await ensureAdminUser();
  const rollback = new Error("rollback synthetic forecast");
  const now = new Date("2092-06-08T12:00:00Z");
  const today = "2092-06-08";
  const dueDate = "2092-06-10";
  await assert.rejects(
    db.$transaction(
      async (tx) => {
        const payer = await tx.payer.create({ data: { name: "Previsão sintética" } });
        const student = await tx.student.create({ data: { fullName: "Aluno sintético" } });
        const expected = new Map<string, number>();
        let total = 0;
        let balance = 0;
        for (const scenario of scenarios) {
          const nominalCents = 10001;
          const { kind = "TUITION", rate = 20, paid = 0, contractual = true } = scenario;
          const contract = contractual
            ? await tx.contract.create({
                data: {
                  payerId: payer.id,
                  studentId: student.id,
                  punctualityDiscountPct: rate,
                  ...(scenario.scholarship
                    ? {
                        scholarshipPct: 50,
                        baseMonthlyAmountCents: 20002,
                        monthlyAmountCents: nominalCents,
                        scholarshipAgreement: "Bolsa sintética",
                      }
                    : {}),
                },
              })
            : null;
          const order = await tx.order.create({
            data: {
              kind,
              contractId: contract?.id ?? null,
              payerId: contract ? null : payer.id,
              principalAmountCents: nominalCents,
              startDate: now,
              dueDay: 10,
            },
          });
          const item = await tx.installment.create({
            data: {
              orderId: order.id,
              dueDate: new Date(dueDate),
              amountCents: nominalCents,
              sequenceNumber: 1,
            },
          });
          if (paid)
            await tx.paymentEntry.create({
              data: {
                payerId: payer.id,
                date: now,
                amountCents: paid,
                method: "PIX",
                allocations: { create: { installmentId: item.id, amountCents: paid } },
              },
            });
          if (scenario.fixed)
            await tx.installmentAdjustment.create({
              data: {
                installmentId: item.id,
                type: "DISCOUNT",
                amountCents: -1000,
                reason: "Desconto fixo",
              },
            });
          if (scenario.rescheduled)
            await tx.installmentAgreement.create({
              data: {
                installmentId: item.id,
                commandId: crypto.randomUUID(),
                commandFingerprint: "synthetic",
                effectiveDate: now,
                previousDueDate: now,
                newDueDate: new Date(dueDate),
                previousChargesCents: 0,
                reductionCents: 0,
                previousBalanceCents: nominalCents,
                reason: "Novo vencimento",
                actorId: ADMIN.id,
                actorName: "Teste",
              },
            });
          if (scenario.charges)
            await tx.installmentAdjustment.createMany({
              data: [
                { type: "INTEREST", chargeOnly: true, installmentId: item.id, amountCents: 100 },
                { type: "LATE_FEE", installmentId: item.id, amountCents: 500 },
              ],
            });
          const quote = quoteSettlement({
            nominalCents,
            terms: {
              dueDate: scenario.rescheduled ? today : dueDate,
              monthlyPct: 0,
              discountPct: kind === "TUITION" && contract ? (rate ?? 0) : 0,
            },
            effectiveDate: today,
            payments: paid ? [{ date: today, amountCents: paid }] : [],
            principalAdjustments: scenario.fixed ? [{ date: today, amountCents: -1000 }] : [],
            suspensions: scenario.rescheduled ? [{ date: today, newDueDate: dueDate }] : [],
            postedInterestCents: 0,
            chargeAdjustments: scenario.charges
              ? [
                  { date: today, amountCents: 500 },
                  { date: today, amountCents: 100 },
                ]
              : [],
          });
          const remaining = quote.settlementCents - quote.outstandingChargesCents;
          expected.set(item.id, paid + remaining);
          total += paid + remaining;
          balance += remaining;
        }
        const rows = await forecastQuery({
          kysely: tx.$kysely,
          businessDate: today,
          search: undefined,
          payerId: payer.id,
        })
          .selectFrom("forecast")
          .select(["installmentId", "forecastCents", forecastBalance.as("balance")])
          .execute();
        assert.equal(rows.length, expected.size);
        assert.equal(
          rows.reduce((sum, row) => sum + row.balance, 0),
          balance,
        );
        for (const row of rows) assert.equal(row.forecastCents, expected.get(row.installmentId));
        assert.equal(
          (await readAnalytics(tx, { year: 2092, now })).months[5]?.expectedCents,
          total,
        );
        assert.equal((await moneySeries(tx, { now, months: 2 })).current.expectedCents, total);
        assert.equal((await receivablesSnapshot(tx, now)).expectedThisMonthCents, total);
        assert.equal((await upcoming(tx, now)).days7.receivableCents, balance);
        const overdue = await forecastQuery({
          kysely: tx.$kysely,
          businessDate: "2092-06-11",
          search: undefined,
          payerId: payer.id,
        })
          .selectFrom("forecast")
          .select("forecastCents")
          .execute();
        assert.equal(
          overdue.reduce((sum, row) => sum + row.forecastCents, 0),
          expected.size * 10001 - 1000,
        );
        throw rollback;
      },
      { timeout: 30000 },
    ),
    (e) => e === rollback,
  );
});

void it("aggregates multiple entries by installment and returns zero for an empty month", async () => {
  const now = new Date("2091-11-15T15:00:00Z");
  const rollback = new Error("rollback snapshot");
  await assert.rejects(
    db.$transaction(async (tx) => {
      const baseline = await receivablesSnapshot(tx, now);
      assert.equal(baseline.expectedThisMonthCents, 0);
      const payer = await tx.payer.create({ data: { name: "Teste de posição" } });
      const order = await tx.order.create({
        data: {
          payerId: payer.id,
          kind: "MATERIAL",
          principalAmountCents: 30000,
          startDate: now,
          dueDay: 10,
        },
      });
      for (const sequenceNumber of [1, 2, 3]) {
        const item = await tx.installment.create({
          data: {
            orderId: order.id,
            sequenceNumber,
            dueDate: new Date(sequenceNumber === 3 ? "2091-10-01" : "2091-11-10"),
            amountCents: 10000,
          },
        });
        for (const amountCents of sequenceNumber === 1
          ? [-2000, 500]
          : sequenceNumber === 2
            ? [1000]
            : []) {
          await tx.installmentAdjustment.create({
            data: { installmentId: item.id, type: "CORRECTION", amountCents },
          });
        }
        for (const amountCents of sequenceNumber === 1
          ? [1000, 2000]
          : sequenceNumber === 2
            ? [11000]
            : []) {
          await tx.paymentEntry.create({
            data: {
              payerId: payer.id,
              method: "PIX",
              amountCents,
              date: now,
              allocations: { create: { installmentId: item.id, amountCents } },
            },
          });
        }
      }
      const result = await receivablesSnapshot(tx, now);
      assert.equal(result.expectedThisMonthCents, 19500);
      assert.equal(result.receivedThisMonthCents - baseline.receivedThisMonthCents, 14000);
      assert.equal(result.overdueCents - baseline.overdueCents, 15500);
      assert.equal(result.ageBuckets.days1To7Cents - baseline.ageBuckets.days1To7Cents, 5500);
      assert.equal(result.ageBuckets.days30PlusCents - baseline.ageBuckets.days30PlusCents, 10000);
      throw rollback;
    }),
    (error) => error === rollback,
  );
});
