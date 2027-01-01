import assert from "node:assert/strict";
import { after, it } from "node:test";
import { db, type TransactionClient } from "@lazuli/db";
import { quoteSettlement } from "@lazuli/domain";
import {
  finance,
  forecastBalance,
  forecastQuery,
  moneySeries,
  upcoming,
} from "../../src/finance/index.js";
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
  ...Array.from({ length: 64 }, (_unused, index) => ({ rate: index * 0.7319 })),
];

void after(() => db.$disconnect());
const NOMINAL_CENTS = 10001;
const NOW = new Date("2092-06-08T12:00:00Z");
const TODAY = "2092-06-08";
const DUE_DATE = "2092-06-10";
type People = { payerId: string; studentId: string };

async function createContract(
  tx: TransactionClient,
  { scenario, people }: { scenario: Scenario; people: People },
): Promise<string | null> {
  const { rate = 20, contractual = true, scholarship } = scenario;
  if (!contractual) return null;
  const contract = await tx.contract.create({
    data: {
      ...people,
      punctualityDiscountPct: rate,
      ...(scholarship
        ? {
            scholarshipPct: 50,
            baseMonthlyAmountCents: 20002,
            monthlyAmountCents: NOMINAL_CENTS,
            scholarshipAgreement: "Bolsa sintética",
          }
        : {}),
    },
  });
  return contract.id;
}

async function createInstallment(
  tx: TransactionClient,
  { scenario, people }: { scenario: Scenario; people: People },
): Promise<string> {
  const contractId = await createContract(tx, { scenario, people });
  const order = await tx.order.create({
    data: {
      kind: scenario.kind ?? "TUITION",
      contractId,
      payerId: contractId ? null : people.payerId,
      principalAmountCents: NOMINAL_CENTS,
      startDate: NOW,
      dueDay: 10,
    },
  });
  const item = await tx.installment.create({
    data: {
      orderId: order.id,
      dueDate: new Date(DUE_DATE),
      amountCents: NOMINAL_CENTS,
      sequenceNumber: 1,
    },
  });
  return item.id;
}

async function recordEvents(
  tx: TransactionClient,
  {
    scenario,
    payerId,
    installmentId,
  }: { scenario: Scenario; payerId: string; installmentId: string },
): Promise<void> {
  if (scenario.paid)
    await tx.paymentEntry.create({
      data: {
        payerId,
        date: NOW,
        amountCents: scenario.paid,
        method: "PIX",
        allocations: { create: { installmentId, amountCents: scenario.paid } },
      },
    });
  if (scenario.fixed)
    await tx.installmentAdjustment.create({
      data: { installmentId, type: "DISCOUNT", amountCents: -1000, reason: "Desconto fixo" },
    });
  if (scenario.rescheduled)
    await tx.installmentAgreement.create({
      data: {
        installmentId,
        commandId: crypto.randomUUID(),
        commandFingerprint: "synthetic",
        effectiveDate: NOW,
        previousDueDate: NOW,
        newDueDate: new Date(DUE_DATE),
        previousChargesCents: 0,
        reductionCents: 0,
        previousBalanceCents: NOMINAL_CENTS,
        reason: "Novo vencimento",
        actorId: ADMIN.id,
        actorName: "Teste",
      },
    });
  if (scenario.charges)
    await tx.installmentAdjustment.createMany({
      data: [
        { type: "INTEREST", chargeOnly: true, installmentId, amountCents: 100 },
        { type: "LATE_FEE", installmentId, amountCents: 500 },
      ],
    });
}

function agreedDiscount({ kind = "TUITION", contractual = true, rate = 20 }: Scenario): number {
  return kind === "TUITION" && contractual ? (rate ?? 0) : 0;
}

/** What the settlement rules still ask for, charges aside. */
function remainingCents(scenario: Scenario): number {
  const { paid, fixed, rescheduled, charges } = scenario;
  const quote = quoteSettlement({
    nominalCents: NOMINAL_CENTS,
    terms: {
      dueDate: rescheduled ? TODAY : DUE_DATE,
      monthlyPct: 0,
      discountPct: agreedDiscount(scenario),
    },
    effectiveDate: TODAY,
    payments: paid ? [{ date: TODAY, amountCents: paid }] : [],
    principalAdjustments: fixed ? [{ date: TODAY, amountCents: -1000 }] : [],
    suspensions: rescheduled ? [{ date: TODAY, newDueDate: DUE_DATE }] : [],
    postedInterestCents: 0,
    chargeAdjustments: charges
      ? [
          { date: TODAY, amountCents: 500 },
          { date: TODAY, amountCents: 100 },
        ]
      : [],
  });
  return quote.settlementCents - quote.outstandingChargesCents;
}

async function assertForecastTotals(
  tx: TransactionClient,
  { total, balance }: { total: number; balance: number },
): Promise<void> {
  const service = finance(tx, ADMIN.id);
  const analytics = await service.analytics({ year: 2092, now: NOW });
  assert.equal(analytics.months[5]?.expectedCents, total);
  const series = await moneySeries(tx, { now: NOW, months: 2 });
  assert.equal(series.current.expectedCents, total);
  const snapshot = await service.receivablesSnapshot(NOW);
  assert.equal(snapshot.expectedThisMonthCents, total);
  const ahead = await upcoming(tx, NOW);
  assert.equal(ahead.days7.receivableCents, balance);
}

void it("matches settlement to the cent across rates, agreements, partial receipts and non-tuition orders", async () => {
  await ensureAdminUser();
  const rollback = new Error("rollback synthetic forecast");
  await assert.rejects(
    db.$transaction(
      async (tx) => {
        const payer = await tx.payer.create({ data: { name: "Previsão sintética" } });
        const student = await tx.student.create({ data: { fullName: "Aluno sintético" } });
        const people = { payerId: payer.id, studentId: student.id };
        const expected = new Map<string, number>();
        let total = 0;
        let balance = 0;
        for (const scenario of scenarios) {
          const installmentId = await createInstallment(tx, { scenario, people });
          await recordEvents(tx, { scenario, payerId: payer.id, installmentId });
          const remaining = remainingCents(scenario);
          const forecast = (scenario.paid ?? 0) + remaining;
          expected.set(installmentId, forecast);
          total += forecast;
          balance += remaining;
        }
        const rows = await forecastQuery({
          kysely: tx.$kysely,
          businessDate: TODAY,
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
        await assertForecastTotals(tx, { total, balance });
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
          expected.size * NOMINAL_CENTS - 1000,
        );
        throw rollback;
      },
      { timeout: 30000 },
    ),
    (error) => error === rollback,
  );
});

void it("aggregates multiple entries by installment and returns zero for an empty month", async () => {
  const now = new Date("2091-11-15T15:00:00Z");
  const rollback = new Error("rollback snapshot");
  await assert.rejects(
    db.$transaction(async (tx) => {
      const baseline = await finance(tx, ADMIN.id).receivablesSnapshot(now);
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
      const schedule = [
        { sequenceNumber: 1, dueDate: "2091-11-10", corrections: [-2000, 500], paid: [1000, 2000] },
        { sequenceNumber: 2, dueDate: "2091-11-10", corrections: [1000], paid: [11000] },
        { sequenceNumber: 3, dueDate: "2091-10-01", corrections: [], paid: [] },
      ];
      for (const { sequenceNumber, dueDate, corrections, paid } of schedule) {
        const item = await tx.installment.create({
          data: {
            orderId: order.id,
            sequenceNumber,
            dueDate: new Date(dueDate),
            amountCents: 10000,
          },
        });
        for (const amountCents of corrections) {
          await tx.installmentAdjustment.create({
            data: { installmentId: item.id, type: "CORRECTION", amountCents },
          });
        }
        for (const amountCents of paid) {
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
      const result = await finance(tx, ADMIN.id).receivablesSnapshot(now);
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

async function reverseReceipt(tx: TransactionClient, installmentId: string): Promise<void> {
  const allocation = await tx.paymentAllocation.findFirstOrThrow({ where: { installmentId } });
  await tx.paymentReversal.create({
    data: {
      paymentEntryId: allocation.paymentEntryId,
      commandId: crypto.randomUUID(),
      commandFingerprint: "forecast",
      kind: "CANCELLATION",
      reason: "Estorno de teste",
      occurredOn: NOW,
      amountCents: allocation.amountCents,
      createdById: ADMIN.id,
      allocations: {
        create: { paymentAllocationId: allocation.id, amountCents: allocation.amountCents },
      },
    },
  });
}

void it("matches the automatic price and forecast balance after changes to terms and receipts", async () => {
  await ensureAdminUser();
  const rollback = new Error("rollback forecast terms");
  await assert.rejects(
    db.$transaction(async (tx) => {
      const { id: payerId } = await tx.payer.create({ data: { name: "Previsão" } });
      const { id: studentId } = await tx.student.create({ data: { fullName: "Teste" } });
      const create = (): Promise<string> =>
        createInstallment(tx, { scenario: {}, people: { payerId, studentId } });
      const fixed = await create();
      await tx.installmentAdjustment.create({
        data: {
          installmentId: fixed,
          type: "DISCOUNT",
          role: "FIXED_DISCOUNT",
          amountCents: -1000,
          reason: "Fixo",
        },
      });
      const fee = await create();
      await tx.installmentAdjustment.create({
        data: { installmentId: fee, type: "LATE_FEE", amountCents: 500, effectiveDate: NOW },
      });
      await recordEvents(tx, { scenario: { paid: 2000 }, payerId, installmentId: fee });
      const reversed = await create();
      await recordEvents(tx, { scenario: { paid: 8001 }, payerId, installmentId: reversed });
      await reverseReceipt(tx, reversed);
      const own = await create();
      await recordEvents(tx, { scenario: { fixed: true }, payerId, installmentId: own });
      await tx.installmentAdjustment.updateMany({
        where: { installmentId: own },
        data: { deletedAt: NOW },
      });
      await tx.installment.update({
        where: { id: own },
        data: {
          agreedTerms: {
            interestRatePctMonthly: null,
            punctualityDiscountPct: 10,
            fixedLateFeeCents: null,
          },
        },
      });
      const rows = await forecastQuery({
        kysely: tx.$kysely,
        businessDate: TODAY,
        search: undefined,
        payerId,
      })
        .selectFrom("forecast")
        .select([
          "installmentId",
          "onTimeAmountCents",
          "forecastCents",
          forecastBalance.as("balance"),
        ])
        .execute();
      for (const facts of [
        { id: fixed, nominal: 9001, rate: 20, paid: 0, charge: 0, price: 7201 },
        { id: fee, nominal: NOMINAL_CENTS, rate: 20, paid: 2000, charge: 500, price: null },
        { id: reversed, nominal: NOMINAL_CENTS, rate: 20, paid: 0, charge: 0, price: 8001 },
        { id: own, nominal: NOMINAL_CENTS, rate: 10, paid: 0, charge: 0, price: 9001 },
      ]) {
        const quote = quoteSettlement({
          nominalCents: facts.nominal,
          terms: { dueDate: DUE_DATE, monthlyPct: 0, discountPct: facts.rate },
          effectiveDate: TODAY,
          payments: facts.paid ? [{ date: TODAY, amountCents: facts.paid }] : [],
          principalAdjustments: [],
          postedInterestCents: 0,
          chargeAdjustments: facts.charge ? [{ date: TODAY, amountCents: facts.charge }] : [],
        });
        const row = rows.find(({ installmentId }) => installmentId === facts.id);
        assert.ok(row);
        assert.equal(row.onTimeAmountCents, facts.price);
        const balance = quote.settlementCents - quote.outstandingChargesCents;
        assert.equal(row.forecastCents, facts.paid + balance);
        assert.equal(row.balance, balance);
      }
      throw rollback;
    }),
    (error) => error === rollback,
  );
});
