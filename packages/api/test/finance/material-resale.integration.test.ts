import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { TRPCError } from "@trpc/server";
import { db, Prisma, type TransactionClient } from "@lazuli/db";
import type { ContractMaterialInput } from "@lazuli/validators";
import { finance } from "../../src/finance/index.js";
import { ADMIN, ensureAdminUser } from "../support/finance-test-support.js";

const ROLLBACK = new Error("Rollback isolated resale scenario");
const settings = {
  childMaterialCashPriceCents: null,
  adultMaterialCashPriceCents: null,
  materialCardFeeRates: Prisma.DbNull,
  childMaterialInstallments: 6,
  childMaterialInstallmentCents: 12300,
  adultMaterialInstallments: 6,
  adultMaterialInstallmentCents: 13600,
  materialCardFeePct: 10,
  tuitionCeilingCents: 25000,
  maximumDiscountPct: 20,
  punctualityDiscountPct: 8,
  interestRatePctMonthly: 2,
  cancellationFeePct: 20,
};

type Fixture = {
  first: string;
  second: string;
  contract: {
    studentId: string;
    payerId: string;
    agreedOn: string;
    startsOn: string;
    firstDueDate: string;
    durationMonths: number;
    monthlyAmountCents: number;
  };
};

/** A student has one enrollment at a time, so the other contract is of the next one. */
const NEXT_YEAR = { startsOn: "2027-02-28", firstDueDate: "2027-02-28" };

async function scenario(
  run: (tx: TransactionClient, data: Fixture) => Promise<void>,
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

async function fixture(tx: TransactionClient): Promise<Fixture> {
  const suffix = randomUUID();
  const product = await tx.productLine.create({
    data: {
      key: suffix,
      name: suffix,
      tracks: {
        create: {
          name: "English Main",
          stages: {
            create: [
              { name: "Essentials 1", internalCode: "E1", sequence: 1 },
              { name: "Essentials 2", internalCode: "E2", sequence: 2 },
            ],
          },
        },
      },
    },
    include: { tracks: { include: { stages: { orderBy: { sequence: "asc" } } } } },
  });
  const [first, second] = product.tracks[0]!.stages;
  const payer = await tx.payer.create({ data: { name: `Resale payer ${suffix}` } });
  const student = await tx.student.create({
    data: { fullName: `Resale student ${suffix}`, status: "ACTIVE" },
  });
  await tx.financeSettings.upsert({
    where: { id: "singleton" },
    create: { id: "singleton", ...settings },
    update: settings,
  });
  return {
    first: first!.id,
    second: second!.id,
    contract: {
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

async function bookSale(
  tx: TransactionClient,
  { stageId, firstDueDate = "2026-01-31" }: { stageId: string; firstDueDate?: string },
): Promise<{ stageId: string; acquisitionSemester: null; acquisition: ContractMaterialInput }> {
  const price = (await finance(tx, ADMIN.id).readMaterialPrice())!.adult;
  return {
    stageId,
    acquisitionSemester: null,
    acquisition: {
      stageIds: [stageId],
      category: "ADULT" as const,
      payment: "CASH" as const,
      installmentCount: 1,
      quoteVersion: price.version,
      expectedTotalCents: price.cashCents,
      firstDueDate,
      schedule: [{ externalInstallments: 1, amountCents: price.cashCents }],
    },
  };
}

function soldAgain(name: string): (error: Error) => boolean {
  return (error: Error): boolean => {
    assert.ok(error instanceof TRPCError);
    assert.equal(
      error.message,
      `O livro ${name} já foi vendido para este aluno. Para cobrá-lo de novo, cancele antes a venda anterior.`,
    );
    assert.equal(error.code, "CONFLICT");
    return true;
  };
}

void before(ensureAdminUser);
void after(() => db.$disconnect());

void it("refuses a renewal that sells again a book the student already bought, even unpaid", async () => {
  await scenario(async (tx, { first, second, contract }) => {
    const service = finance(tx, ADMIN.id);
    const original = await service.createMonthlyContract({
      ...contract,
      commandId: randomUUID(),
      books: [await bookSale(tx, { stageId: first })],
    });
    const renewal = {
      ...contract,
      commandId: randomUUID(),
      renewedFromId: original.id,
      agreedOn: "2027-01-15",
      startsOn: "2027-02-28",
      firstDueDate: "2027-02-28",
      books: [
        await bookSale(tx, { stageId: second, firstDueDate: "2027-02-28" }),
        await bookSale(tx, { stageId: first, firstDueDate: "2027-02-28" }),
      ],
    };
    await assert.rejects(service.createMonthlyContract(renewal), soldAgain("Essentials 1 · E1"));
    const sales = await tx.materialOrder.count({
      where: { order: { contract: { studentId: contract.studentId } } },
    });
    assert.equal(sales, 1);
  });
});

void it("refuses a later acquisition of a book sold on another contract of the student", async () => {
  await scenario(async (tx, { first, second, contract }) => {
    const service = finance(tx, ADMIN.id);
    await service.createMonthlyContract({
      ...contract,
      commandId: randomUUID(),
      books: [await bookSale(tx, { stageId: first })],
    });
    const other = await service.createMonthlyContract({
      ...contract,
      ...NEXT_YEAR,
      commandId: randomUUID(),
      books: [await bookSale(tx, { stageId: second })],
    });
    const { acquisition } = await bookSale(tx, { stageId: first });
    await assert.rejects(
      service.addContractMaterial({
        commandId: randomUUID(),
        contractId: other.id,
        firstDueDate: "2026-02-28",
        material: acquisition,
      }),
      soldAgain("Essentials 1 · E1"),
    );
  });
});

void it("sells the book again once the earlier sale was cancelled", async () => {
  await scenario(async (tx, { first, contract }) => {
    const service = finance(tx, ADMIN.id);
    const original = await service.createMonthlyContract({
      ...contract,
      commandId: randomUUID(),
      books: [await bookSale(tx, { stageId: first })],
    });
    await tx.order.updateMany({
      where: { contractId: original.id, kind: "MATERIAL" },
      data: { cancelledAt: new Date(), cancelledReason: "Venda refeita" },
    });
    const again = await service.createMonthlyContract({
      ...contract,
      ...NEXT_YEAR,
      commandId: randomUUID(),
      books: [await bookSale(tx, { stageId: first })],
    });
    const sales = await tx.materialOrder.count({
      where: { order: { contractId: again.id, cancelledAt: null } },
    });
    assert.equal(sales, 1);
  });
});
