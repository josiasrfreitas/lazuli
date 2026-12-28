import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { db, Prisma, type TransactionClient } from "@lazuli/db";
import { FINANCE_DUE_DAY_FIFTH } from "@lazuli/domain";
import { finance, ORDER_LOCKED_MESSAGE } from "../../src/finance/index.js";
import { ADMIN, ensureAdminUser } from "../support/finance-test-support.js";

const ADULT_VERSION = createHash("sha256").update('["single-receipt-v1",6,13600,10]').digest("hex");
const NOW = new Date("2026-02-02T12:00:00Z");
const ROLLBACK = new Error("Rollback isolated material scenario");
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

type Service = ReturnType<typeof finance>;
type Values = Awaited<ReturnType<typeof fixture>>["values"];

async function contractWithMaterial(
  service: Service,
  { values, stageId }: { values: Values; stageId: string },
): Promise<{ contractId: string; orderId: string; installmentId: string }> {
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
  const detail = await service.readContract(contract.id, NOW);
  const order = detail.orders.find((item) => item.kind === "MATERIAL")!;
  return { contractId: contract.id, orderId: order.id, installmentId: order.installments[0]!.id };
}

function pay(
  service: Service,
  { values, installmentId }: { values: Values; installmentId: string },
): ReturnType<Service["registerPayment"]> {
  return service.registerPayment({
    commandId: randomUUID(),
    payerId: values.payerId,
    date: new Date("2026-02-02T00:00:00Z"),
    method: "PIX",
    amountCents: 10000,
    allocations: [{ installmentId, amountCents: 10000 }],
  });
}

void it("cancels an unpaid material once, keeps its rows and removes it from the ledger and balances", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const service = finance(tx, ADMIN.id);
    const { contractId, orderId, installmentId } = await contractWithMaterial(service, {
      values,
      stageId,
    });
    const before = await service.studentSummary({ studentId: values.studentId, now: NOW });
    const command = { orderId, reason: "Aluno desistiu do livro", commandId: randomUUID() };
    const cancelled = await service.cancelMaterialOrder(command, NOW);
    assert.equal(cancelled.orderId, orderId);
    assert.equal(cancelled.contractId, contractId);
    // A retry of the same command returns the original cancellation; a new command is refused.
    const replay = await service.cancelMaterialOrder(command, new Date("2026-02-03T12:00:00Z"));
    assert.deepEqual(replay, cancelled);
    await assert.rejects(
      service.cancelMaterialOrder({ ...command, commandId: randomUUID() }, NOW),
      /já foi cancelado/u,
    );
    const stored = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { installments: true, material: true },
    });
    assert.equal(stored.cancelledAt?.toISOString(), NOW.toISOString());
    assert.equal(stored.cancelledReason, "Aluno desistiu do livro");
    assert.equal(stored.cancelledCommandId, command.commandId);
    assert.equal(stored.updatedById, ADMIN.id);
    assert.equal(stored.deletedAt, null);
    assert.equal(stored.installments.length, 1);
    assert.ok(stored.material);
    const ledger = await service.installments(
      { view: "all", page: 1, pageSize: 25, studentId: values.studentId },
      NOW,
    );
    assert.ok("rows" in ledger);
    assert.equal(
      ledger.rows.some((row) => row.installmentId === installmentId),
      false,
    );
    const after = await service.studentSummary({ studentId: values.studentId, now: NOW });
    // The first tuition installment stays overdue; only the book's 73440 leaves the balance.
    assert.equal(before.overdueCents - after.overdueCents, 73440);
    await assert.rejects(pay(service, { values, installmentId }), /pedido cancelado/u);
    assert.equal(await tx.paymentAllocation.count({ where: { installmentId } }), 0);
  });
});

void it("refuses to cancel a material with a payment until the payment is reversed", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const service = finance(tx, ADMIN.id);
    const { orderId, installmentId } = await contractWithMaterial(service, { values, stageId });
    const payment = await pay(service, { values, installmentId });
    const command = { orderId, reason: "Aluno desistiu do livro", commandId: randomUUID() };
    await assert.rejects(service.cancelMaterialOrder(command, NOW), /Cancele o recebimento/u);
    const refused = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
    assert.equal(refused.cancelledAt, null);
    const allocation = await tx.paymentAllocation.findFirstOrThrow({
      where: { paymentEntryId: payment.paymentEntry.id },
    });
    await service.reversePayment(
      {
        commandId: randomUUID(),
        paymentEntryId: payment.paymentEntry.id,
        kind: "CANCELLATION",
        seenAvailableCents: 10000,
        allocations: [{ paymentAllocationId: allocation.id, amountCents: 10000 }],
      },
      NOW,
    );
    const cancelled = await service.cancelMaterialOrder(command, NOW);
    assert.equal(cancelled.orderId, orderId);
  });
});

void it("refuses to cancel an order that is not a material", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const service = finance(tx, ADMIN.id);
    const { contractId } = await contractWithMaterial(service, { values, stageId });
    const tuition = await tx.order.findFirstOrThrow({ where: { contractId, kind: "TUITION" } });
    await assert.rejects(
      service.cancelMaterialOrder(
        { orderId: tuition.id, reason: "Tentativa indevida", commandId: randomUUID() },
        NOW,
      ),
      /Material não encontrado/u,
    );
    const untouched = await tx.order.findUniqueOrThrow({ where: { id: tuition.id } });
    assert.equal(untouched.cancelledAt, null);
  });
});

void it("locks a cancelled standalone material against schedule edits", async () => {
  await scenario(async (tx, { values }) => {
    const service = finance(tx, ADMIN.id);
    const schedule: Omit<Parameters<Service["createOrder"]>[0], "payer" | "commandId"> = {
      kind: "MATERIAL",
      beneficiaryStudentIds: [values.studentId],
      principalAmountCents: 60000,
      installmentCount: 2,
      startDate: new Date("2026-01-03T00:00:00Z"),
      dueDay: FINANCE_DUE_DAY_FIFTH,
    };
    const created = await service.createOrder({
      ...schedule,
      commandId: randomUUID(),
      payer: { mode: "existing", payerId: values.payerId },
    });
    await service.cancelMaterialOrder(
      { orderId: created.order.id, reason: "Livro devolvido", commandId: randomUUID() },
      NOW,
    );
    await assert.rejects(
      service.updateOrder({
        ...schedule,
        orderId: created.order.id,
        installmentCount: 3,
        seen: {
          kind: "MATERIAL",
          beneficiaryStudentId: values.studentId,
          principalAmountCents: 60000,
          installmentCount: 2,
          firstDueDate: "2026-01-05",
          description: null,
        },
      }),
      (error: Error) => error.message === ORDER_LOCKED_MESSAGE,
    );
  });
});

void it("removes a planned book only once no live sale of its stage remains on the contract", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const service = finance(tx, ADMIN.id);
    // A book promised in the contract and charged at signing, as the contract form does it.
    const contract = await service.createMonthlyContract({
      ...values,
      books: [
        {
          stageId,
          acquisitionSemester: null,
          acquisition: {
            stageIds: [stageId],
            category: "ADULT",
            payment: "INSTALLMENTS",
            installmentCount: 6,
            quoteVersion: ADULT_VERSION,
            expectedTotalCents: 81600,
          },
        },
      ],
    });
    const contractId = contract.id;
    const detail = await service.readContract(contractId, NOW);
    const orderId = detail.orders.find((item) => item.kind === "MATERIAL")!.id;
    const slot = await tx.contractBook.findFirstOrThrow({ where: { contractId, stageId } });
    const command = {
      contractId,
      semester: slot.semester,
      reason: "Aluna não vai usar o livro",
      commandId: randomUUID(),
    };
    // The sale is live, so the promised book stays.
    await assert.rejects(service.removePlannedBook(command), /Cancele o material/u);
    assert.ok(
      await tx.contractBook.findUnique({
        where: { contractId_semester: { contractId, semester: slot.semester } },
      }),
    );
    await service.cancelMaterialOrder(
      { orderId, reason: "Aluna não vai usar o livro", commandId: randomUUID() },
      NOW,
    );
    const removed = await service.removePlannedBook(command);
    assert.deepEqual(removed, {
      contractId,
      semester: slot.semester,
      stageId,
      stageName: "Essentials 1",
    });
    const remaining = await tx.contractBook.findMany({ where: { contractId } });
    assert.equal(
      remaining.some((row) => row.semester === slot.semester),
      false,
    );
    const books = await service.studentBooks({ studentId: values.studentId, now: NOW });
    assert.equal(
      books.planned.some((book) => book.contractId === contractId && book.stageId === stageId),
      false,
    );
    await assert.rejects(service.removePlannedBook(command), /não encontrado/u);
  });
});
