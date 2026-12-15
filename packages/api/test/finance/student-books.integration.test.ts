import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { db, type TransactionClient } from "@lazuli/db";
import type { ContractMaterialInput } from "@lazuli/validators";
import { finance } from "../../src/finance/index.js";
import { installmentPayments } from "../../src/finance/payment-proofs.js";
import { ADMIN, contextFor, ensureAdminUser } from "../support/finance-test-support.js";

const NOW = new Date("2026-02-02T12:00:00Z");
const ROLLBACK = new Error("Rollback isolated book scenario");
const PRICE_CENTS = 60_000;

type Scenario = {
  tx: TransactionClient;
  service: ReturnType<typeof finance>;
  studentId: string;
  contractId: string;
  stages: string[];
  terms: (stageId: string, changes?: Partial<ContractMaterialInput>) => ContractMaterialInput;
};

async function scenario(run: (values: Scenario) => Promise<void>): Promise<void> {
  try {
    await db.$transaction(
      async (tx) => {
        await run(await fixture(tx));
        throw ROLLBACK;
      },
      { timeout: 20_000 },
    );
  } catch (error) {
    if (error !== ROLLBACK) throw error;
  }
}

/** A year of contract with one book still promised, as contracts held before every sale charged. */
async function fixture(tx: TransactionClient): Promise<Scenario> {
  const suffix = randomUUID();
  const product = await tx.productLine.create({
    data: {
      key: suffix,
      name: suffix,
      tracks: {
        create: {
          name: "Books",
          stages: {
            create: [1, 2, 3].map((sequence) => ({
              name: `Essentials ${sequence}`,
              internalCode: `E${sequence}`,
              sequence,
            })),
          },
        },
      },
    },
    include: { tracks: { include: { stages: { orderBy: { sequence: "asc" } } } } },
  });
  const stages = product.tracks[0]!.stages.map((stage) => stage.id);
  const payer = await tx.payer.create({ data: { name: `Book payer ${suffix}` } });
  const student = await tx.student.create({
    data: { fullName: `Book student ${suffix}`, status: "ACTIVE" },
  });
  const settings = {
    adultMaterialCashPriceCents: PRICE_CENTS,
    tuitionCeilingCents: 25_000,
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
  const service = finance(tx, ADMIN.id);
  const contract = await service.createMonthlyContract({
    commandId: randomUUID(),
    studentId: student.id,
    payerId: payer.id,
    agreedOn: "2026-01-01",
    startsOn: "2026-01-31",
    firstDueDate: "2026-01-31",
    durationMonths: 12,
    monthlyAmountCents: 25_000,
    books: [{ stageId: stages[1]!, acquisitionSemester: 2, agreedPriceCents: 50_000 }],
  });
  const quoteVersion = (await service.readMaterialPrice())!.adult.version;
  return {
    tx,
    service,
    studentId: student.id,
    contractId: contract.id,
    stages,
    terms: (stageId, changes) => ({
      stageIds: [stageId],
      category: "ADULT",
      payment: "CASH",
      installmentCount: 1,
      quoteVersion,
      expectedTotalCents: PRICE_CENTS,
      schedule: [{ externalInstallments: 1 }],
      ...changes,
    }),
  };
}

void before(ensureAdminUser);
void after(() => db.$disconnect());

void it("keeps every installment of a sold book together and lists only promised books apart", async () => {
  await scenario(async ({ service, studentId, contractId, stages, terms }) => {
    const before = await service.studentBooks({ studentId, now: NOW });
    assert.deepEqual(before.groups, []);
    assert.deepEqual(before.soldStageIds, []);
    assert.deepEqual(before.planned, [
      {
        contractId,
        semester: 1,
        stageId: stages[1],
        name: "Essentials 2",
        acquisitionSemester: 2,
        agreedPriceCents: 50_000,
      },
    ]);

    const sale = { contractId, commandId: randomUUID(), firstDueDate: "2026-02-28" };
    const line = { externalInstallments: 1 };
    const first = await service.addContractMaterial({
      ...sale,
      material: terms(stages[0]!, { schedule: [line, line, line] }),
    });
    const promised = await service.addContractMaterial({
      ...sale,
      commandId: randomUUID(),
      firstDueDate: "2026-02-10",
      semester: 1,
      material: terms(stages[1]!, { priceOverrideCents: 50_000 }),
    });
    const free = await service.addContractMaterial({
      ...sale,
      commandId: randomUUID(),
      material: terms(stages[2]!, { scholarshipPct: 100, scholarshipAgreement: "Bolsa" }),
    });

    const { groups, planned, soldStageIds } = await service.studentBooks({ studentId, now: NOW });
    assert.deepEqual(planned, []);
    assert.deepEqual(new Set(soldStageIds), new Set(stages));
    // Next due date first; a book with nothing to charge closes the list.
    assert.deepEqual(
      groups.map(({ orderId, name, rows }) => ({
        orderId,
        name,
        rows: rows.map((row) => [row.sequenceNumber, row.dueDate, row.originalAmountCents]),
      })),
      [
        {
          orderId: promised.orderId,
          name: "Essentials 2",
          rows: [[1, "2026-02-10", 50_000]],
        },
        {
          orderId: first.orderId,
          name: "Essentials 1",
          rows: [
            [1, "2026-02-28", 20_000],
            [2, "2026-03-28", 20_000],
            [3, "2026-04-28", 20_000],
          ],
        },
        { orderId: free.orderId, name: "Essentials 3", rows: [] },
      ],
    );
  });
});

void it("tells how a paid book was received and whether a proof is attached", async () => {
  await scenario(async ({ tx, service, studentId, contractId, stages, terms }) => {
    const { orderId } = await service.addContractMaterial({
      commandId: randomUUID(),
      contractId,
      firstDueDate: "2026-02-02",
      semester: 1,
      material: terms(stages[1]!, {
        schedule: undefined,
        receivedMethod: "PIX",
        priceOverrideCents: 50_000,
      }),
    });
    const row = async (): Promise<{ hasProof?: boolean | undefined; id: string }> => {
      const { groups } = await service.studentBooks({ studentId, now: NOW });
      const [paid] = groups.find((group) => group.orderId === orderId)!.rows;
      assert.equal(paid!.status, "PAID");
      assert.equal(paid!.paymentMethodNames?.length, 1);
      return { hasProof: paid!.hasProof, id: paid!.installmentId };
    };
    const { hasProof, id } = await row();
    assert.equal(hasProof, false);
    const context = { ...contextFor(ADMIN, NOW), db: tx as typeof db };
    const { rows } = await installmentPayments(context, id);
    const payment = rows[0]!;
    assert.equal(payment.amountCents, 50_000);
    assert.match(payment.payerName, /^Book payer/u);
    assert.equal(payment.externalInstallments, 1);
    assert.deepEqual(payment.proofs, []);
    await tx.paymentProof.create({
      data: {
        paymentEntryId: payment.id,
        uploadedById: ADMIN.id,
        fileName: "comprovante.pdf",
        contentType: "application/pdf",
        byteLength: 10,
        sha256: "0".repeat(64),
        bucket: "test",
        key: randomUUID(),
      },
    });
    const attached = await row();
    assert.equal(attached.hasProof, true);
  });
});
