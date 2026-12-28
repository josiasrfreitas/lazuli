import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { db, Prisma, type TransactionClient } from "@lazuli/db";
import { readAcquiredStages } from "@lazuli/db/material-purchases";
import {
  addContractMaterialInputSchema,
  financeInstallmentsInputSchema,
  type AddContractMaterialInput,
} from "@lazuli/validators";
import { finance, type FinanceModule } from "../../src/finance/index.js";
import { ADMIN, ensureAdminUser } from "../support/finance-test-support.js";
import { restructureFixture } from "../support/restructure-fixture.js";

const NOW = new Date("2026-12-26T12:00:00Z");
const PRICE_CENTS = 30_000;
const TUITION_CENTS = 10_001;
void before(ensureAdminUser);
void after(() => db.$disconnect());

type Fixture = Awaited<ReturnType<typeof restructureFixture>> & {
  tx: TransactionClient;
  service: FinanceModule;
  stageId: string;
  settings: { version: string };
};

/** The contract of the fixture ran from 2025-01-01 to 2025-05-01, so it is finished at NOW. */
async function scenario(work: (input: Fixture) => Promise<void>): Promise<void> {
  const sentinel = new Error("rollback");
  await assert.rejects(
    db.$transaction(
      async (tx) => {
        const key = randomUUID();
        const product = await tx.productLine.create({
          data: {
            key,
            name: key,
            tracks: {
              create: {
                name: "English Main",
                stages: { create: { name: "Essentials 1", internalCode: "E1", sequence: 1 } },
              },
            },
          },
          include: { tracks: { include: { stages: true } } },
        });
        const prices = {
          childMaterialCashPriceCents: PRICE_CENTS,
          adultMaterialCashPriceCents: PRICE_CENTS,
          materialCardFeeRates: Prisma.DbNull,
          childMaterialInstallments: 1,
          childMaterialInstallmentCents: PRICE_CENTS,
          adultMaterialInstallments: 1,
          adultMaterialInstallmentCents: PRICE_CENTS,
          materialCardFeePct: 0,
        };
        await tx.financeSettings.upsert({
          where: { id: "singleton" },
          create: { id: "singleton", ...prices },
          update: prices,
        });
        const service = finance(tx, ADMIN.id);
        const price = await service.readMaterialPrice();
        await work({
          tx,
          service,
          stageId: product.tracks[0]!.stages[0]!.id,
          settings: { version: price!.adult.version },
          ...(await restructureFixture(tx)),
        });
        throw sentinel;
      },
      { timeout: 30_000 },
    ),
    (error) => error === sentinel,
  );
}

type Parties = Pick<AddContractMaterialInput, "contractId" | "studentId" | "payer">;
function sale(
  { stageId, settings }: Fixture,
  { count = 1, scholarship, ...parties }: Parties & { count?: number; scholarship?: number },
): AddContractMaterialInput {
  return addContractMaterialInputSchema.parse({
    commandId: randomUUID(),
    firstDueDate: "2026-12-31",
    ...parties,
    material: {
      stageIds: [stageId],
      category: "ADULT",
      payment: "CASH",
      installmentCount: 1,
      quoteVersion: settings.version,
      expectedTotalCents: PRICE_CENTS,
      schedule: Array.from({ length: count }, () => ({ externalInstallments: 1 })),
      ...(scholarship && { scholarshipPct: scholarship, scholarshipAgreement: "Acordo" }),
    },
  });
}

async function newStudent(tx: TransactionClient): Promise<string> {
  const { id } = await tx.student.create({
    data: { fullName: "Aluna sem contrato", status: "ACTIVE" },
  });
  return id;
}
const existing = (payerId: string): AddContractMaterialInput["payer"] => ({
  mode: "existing",
  payerId,
});

void it("sells a book to a student with no contract, once, and counts it everywhere", async () => {
  await scenario(async (fixture) => {
    const { tx, service, stageId, payerId } = fixture;
    const studentId = await newStudent(tx);
    const values = sale(fixture, { studentId, payer: existing(payerId), count: 3 });
    const sold = await service.addContractMaterial(values, NOW);
    assert.equal(sold.contractId, null);
    const { name } = await tx.payer.findUniqueOrThrow({ where: { id: payerId } });
    assert.equal(sold.payerName, name);
    assert.deepEqual(await service.addContractMaterial(values, NOW), sold);
    await assert.rejects(
      service.addContractMaterial({ ...values, firstDueDate: "2027-01-10" }, NOW),
      /dados diferentes/,
    );
    await assert.rejects(
      service.addContractMaterial({ ...values, commandId: randomUUID() }, NOW),
      /já foi vendido/,
    );
    const books = await service.studentBooks({ studentId, now: NOW });
    assert.deepEqual(books.soldStageIds, [stageId]);
    assert.equal(books.groups[0]?.contractId, null);
    assert.equal(books.groups[0]?.name, "Essentials 1");
    assert.deepEqual(
      books.groups[0]?.rows.map((row) => [row.dueDate, row.originalAmountCents, row.payer.id]),
      [
        ["2026-12-31", 10_000, payerId],
        ["2027-01-31", 10_000, payerId],
        ["2027-02-28", 10_000, payerId],
      ],
    );
    const listed = await service.installments(
      financeInstallmentsInputSchema.parse({ view: "all", studentId, origins: ["MATERIAL"] }),
      NOW,
    );
    assert.equal(listed.view === "all" ? listed.total : 0, 3);
    const summary = await service.studentSummary({ studentId, now: NOW });
    assert.equal(summary.outstandingCents, PRICE_CENTS);

    const owned = async (): Promise<string[]> => {
      const acquired = await readAcquiredStages(tx, [studentId]);
      return [...(acquired.get(studentId) ?? [])];
    };
    const unpaid = await owned();
    assert.equal(unpaid.length, 0);
    const line = await tx.installment.findFirstOrThrow({ where: { orderId: sold.orderId } });
    await service.registerPayment({
      commandId: randomUUID(),
      payerId,
      date: new Date("2026-12-20"),
      method: "PIX",
      amountCents: line.amountCents,
      allocations: [{ installmentId: line.id, amountCents: line.amountCents }],
    });
    assert.deepEqual(await owned(), [stageId]);
  });
});

void it("frees the book when the sale is cancelled, and a late retry does not sell it again", async () => {
  await scenario(async (fixture) => {
    const { tx, service, payerId } = fixture;
    const studentId = await newStudent(tx);
    const values = sale(fixture, { studentId, payer: existing(payerId) });
    const { orderId } = await service.addContractMaterial(values, NOW);
    await service.cancelMaterialOrder(
      { orderId, reason: "Livro devolvido", commandId: randomUUID() },
      NOW,
    );
    await assert.rejects(service.addContractMaterial(values, NOW), /depois cancelada/);
    const again = await service.addContractMaterial({ ...values, commandId: randomUUID() }, NOW);
    assert.notEqual(again.orderId, orderId);
  });
});

void it("creates the payer with the sale and gives the book on a full book scholarship", async () => {
  await scenario(async (fixture) => {
    const { tx, service, stageId } = fixture;
    const studentId = await newStudent(tx);
    const { orderId } = await service.addContractMaterial(
      sale(fixture, {
        studentId,
        scholarship: 100,
        payer: {
          mode: "create",
          name: "Pagadora nova",
          documentType: "RG",
          documentNumber: "1234567",
          email: "pagadora@example.com",
        },
      }),
      NOW,
    );
    const order = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { payer: true, installments: true, material: true },
    });
    assert.equal(order.payer?.name, "Pagadora nova");
    assert.equal(order.principalAmountCents, 0);
    assert.equal(order.installments.length, 0);
    assert.equal(order.material?.listPriceCents, PRICE_CENTS);
    const books = await service.studentBooks({ studentId, now: NOW });
    assert.deepEqual(books.soldStageIds, [stageId]);
    assert.equal(books.groups.length, 1);
  });
});

for (const [name, term, scholarshipPct] of [
  ["a finished contract", { startsOn: "2025-01-01", endsOn: "2025-05-01" }, 0],
  ["a future contract", { startsOn: "2027-02-01", endsOn: "2028-01-31" }, 0],
  ["a partial tuition scholarship", { startsOn: "2026-02-01", endsOn: "2027-01-31" }, 50],
  ["a full tuition scholarship", { startsOn: "2026-02-01", endsOn: "2027-01-31" }, 100],
] as const) {
  void it(`links the sale to ${name} at the full price of the book`, async () => {
    await scenario(async (fixture) => {
      const { tx, service, contractId, studentId, orderId, payerId } = fixture;
      await tx.contract.update({
        where: { id: contractId },
        data: {
          startsOn: new Date(term.startsOn),
          endsOn: new Date(term.endsOn),
          scholarshipPct,
          ...(scholarshipPct > 0 && { scholarshipAgreement: "Acordo" }),
          ...(scholarshipPct > 0 && {
            monthlyAmountCents: Math.round(TUITION_CENTS * (1 - scholarshipPct / 100)),
          }),
        },
      });
      if (scholarshipPct === 100)
        await tx.order.update({ where: { id: orderId }, data: { deletedAt: NOW } });
      // Due outside the term in three of the four cases, which is never refused.
      const sold = await service.addContractMaterial(sale(fixture, { contractId, count: 2 }), NOW);
      assert.equal(sold.contractId, contractId);
      const { groups } = await service.studentBooks({ studentId, now: NOW });
      const group = groups.find((row) => row.orderId === sold.orderId);
      assert.equal(group?.contractId, contractId);
      assert.deepEqual(
        group?.rows.map((row) => [row.originalAmountCents, row.payer.id]),
        [
          [PRICE_CENTS / 2, payerId],
          [PRICE_CENTS / 2, payerId],
        ],
      );
      const summary = await service.studentSummary({ studentId, now: NOW });
      const tuition = scholarshipPct === 100 ? 0 : TUITION_CENTS;
      assert.equal(summary.outstandingCents, PRICE_CENTS + tuition);
    });
  });
}

void it("does not hold a sale to the price agreed in a finished contract", async () => {
  await scenario(async (fixture) => {
    const { tx, service, contractId, stageId } = fixture;
    await tx.contractBook.create({
      data: { contractId, semester: 1, stageId, agreedPriceCents: 9900 },
    });
    const early = new Date("2025-03-01T12:00:00Z");
    await assert.rejects(
      service.addContractMaterial(sale(fixture, { contractId }), early),
      /valor combinado no contrato/,
    );
    const sold = await service.addContractMaterial(sale(fixture, { contractId }), NOW);
    assert.equal(sold.contractId, contractId);
  });
});

void it("accepts a due date outside the contract and off the tuition day, even without a schedule", async () => {
  // The contract runs from 2025-01-01 to 2025-05-01.
  for (const firstDueDate of ["2024-12-31", "2025-02-17", "2026-12-31"])
    await scenario(async (fixture) => {
      const { tx, service, contractId } = fixture;
      const { material, ...values } = sale(fixture, { contractId });
      const { schedule: _schedule, ...plain } = material;
      const sold = await service.addContractMaterial(
        { ...values, firstDueDate, material: plain },
        NOW,
      );
      const order = await tx.order.findUniqueOrThrow({
        where: { id: sold.orderId },
        include: { installments: true },
      });
      assert.equal(order.contractId, contractId);
      assert.deepEqual(
        order.installments.map((row) => row.dueDate.toISOString().slice(0, 10)),
        [firstDueDate],
      );
    });
});

void it("takes the parties from the contract or from the sale, never from both", () => {
  const id = randomUUID();
  const base = { commandId: id, firstDueDate: "2026-12-31", material: {} };
  const messages = (parties: object): string[] =>
    addContractMaterialInputSchema
      .safeParse({
        ...base,
        material: {
          stageIds: [id],
          category: "ADULT",
          payment: "CASH",
          installmentCount: 1,
          quoteVersion: "a".repeat(64),
          expectedTotalCents: PRICE_CENTS,
          schedule: [{ externalInstallments: 1 }],
        },
        ...parties,
      })
      .error?.issues.map((issue) => issue.path.join(".")) ?? [];
  assert.deepEqual(messages({ contractId: id }), []);
  assert.deepEqual(messages({ studentId: id, payer: existing(id) }), []);
  assert.deepEqual(messages({ studentId: id }), ["payer"]);
  assert.deepEqual(messages({ payer: existing(id) }), ["studentId"]);
  assert.deepEqual(messages({ contractId: id, studentId: id }), ["studentId"]);
});
