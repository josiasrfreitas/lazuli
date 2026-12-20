import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { db, Prisma, type TransactionClient } from "@lazuli/db";
import { finance } from "../../src/finance/index.js";
import { ADMIN, ensureAdminUser } from "../support/finance-test-support.js";

const ADULT_VERSION = createHash("sha256").update('["single-receipt-v1",6,13600,10]').digest("hex");
const NOW = new Date("2026-02-02T12:00:00Z");
const ROLLBACK = new Error("Rollback isolated hub scenario");
const prices = {
  childMaterialCashPriceCents: null,
  adultMaterialCashPriceCents: null,
  materialCardFeeRates: Prisma.DbNull,
  childMaterialInstallments: 6,
  childMaterialInstallmentCents: 12300,
  adultMaterialInstallments: 6,
  adultMaterialInstallmentCents: 13600,
  materialCardFeePct: 10,
};
async function scenario(
  run: (tx: TransactionClient, data: Awaited<ReturnType<typeof fixture>>) => Promise<void>,
): Promise<void> {
  try {
    await db.$transaction(
      async (tx) => {
        await run(tx, await fixture(tx));
        throw ROLLBACK;
      },
      { timeout: 20000 },
    );
  } catch (error) {
    if (error !== ROLLBACK) throw error;
  }
}
async function fixture(tx: TransactionClient): Promise<{
  stageId: string;
  values: {
    commandId: string;
    studentId: string;
    payerId: string;
    agreedOn: string;
    startsOn: string;
    firstDueDate: string;
    durationMonths: number;
    monthlyAmountCents: number;
  };
}> {
  const suffix = randomUUID();
  const product = await tx.productLine.create({
    data: {
      key: suffix,
      name: suffix,
      tracks: {
        create: {
          name: "Robótica",
          stages: { create: { name: "Essentials 1", internalCode: "E1", sequence: 1 } },
        },
      },
    },
    include: { tracks: { include: { stages: true } } },
  });
  const stageId = product.tracks[0]!.stages[0]!.id;
  const payer = await tx.payer.create({ data: { name: `Material payer ${suffix}` } });
  const student = await tx.student.create({
    data: { fullName: `Material student ${suffix}`, status: "ACTIVE" },
  });
  const settings = {
    ...prices,
    tuitionCeilingCents: 25000,
    maximumDiscountPct: 20,
    punctualityDiscountPct: 8,
    interestRatePctMonthly: 2,
    cancellationFeePct: 20,
  };
  await tx.financeSettings.upsert({
    where: { id: "singleton" },
    create: { id: "singleton", ...settings },
    update: settings,
  });
  return {
    stageId,
    values: {
      commandId: randomUUID(),
      studentId: student.id,
      payerId: payer.id,
      agreedOn: "2026-01-01",
      startsOn: "2026-01-31",
      firstDueDate: "2026-01-31",
      durationMonths: 12,
      monthlyAmountCents: 25000,
    },
  };
}
void before(ensureAdminUser);
void after(() => db.$disconnect());

void it("reads the hub: periods with the contract, and charges and books of one contract", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const service = finance(tx, ADMIN.id);
    const contract = await service.createMonthlyContract({
      ...values,
      material: {
        stageIds: [stageId],
        category: "ADULT",
        payment: "INSTALLMENTS",
        installmentCount: 6,
        quoteVersion: ADULT_VERSION,
        expectedTotalCents: 81600,
      },
    });
    const other = await tx.contract.create({
      data: {
        payerId: values.payerId,
        studentId: values.studentId,
        startsOn: new Date("2024-02-01"),
        endsOn: new Date("2024-06-30"),
      },
    });
    const periods = await service.studentPeriods({ studentId: values.studentId, now: NOW });
    const keyed = Object.fromEntries(
      periods.flatMap((period) => period.contracts.map((row) => [row.id, row.status])),
    );
    assert.equal(keyed[contract.id], "CURRENT");
    assert.equal(keyed[other.id], "ENDED");
    const all = await service.installments(
      { view: "all", page: 1, pageSize: 50, studentId: values.studentId },
      NOW,
    );
    const scoped = await service.installments(
      { view: "all", page: 1, pageSize: 50, studentId: values.studentId, contractId: contract.id },
      NOW,
    );
    const empty = await service.installments(
      { view: "all", page: 1, pageSize: 50, studentId: values.studentId, contractId: other.id },
      NOW,
    );
    assert.ok("total" in all && "total" in scoped && "total" in empty);
    assert.ok(all.total > 0);
    assert.equal(scoped.total, all.total);
    assert.equal(empty.total, 0);
    const books = await service.studentBooks({ studentId: values.studentId, now: NOW });
    assert.deepEqual(
      books.groups.map((group) => group.contractId),
      [contract.id],
    );
  });
});
