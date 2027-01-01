import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createCaller } from "@lazuli/api";
import { db, Prisma, type TransactionClient } from "@lazuli/db";
import type { AddContractMaterialInput } from "@lazuli/validators";
import { readAcquiredStages } from "../../src/finance/index.js";
import { readMaterialCoverage, soldStages } from "@lazuli/db/material-purchases";
import { finance } from "../../src/finance/index.js";
import { ADMIN, contextFor, ensureAdminUser } from "../support/finance-test-support.js";

const ADULT_VERSION = createHash("sha256").update('["single-receipt-v1",6,13600,10]').digest("hex");
const CHILD_VERSION = createHash("sha256").update('["single-receipt-v1",6,12300,10]').digest("hex");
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
/** A book is sold once per student, so a later sale in the same scenario needs another stage. */
async function nextStage(tx: TransactionClient, stageId: string): Promise<string> {
  const stage = await tx.stage.findUniqueOrThrow({ where: { id: stageId } });
  const next = await tx.stage.create({
    data: { trackId: stage.trackId, name: "Essentials 2", internalCode: "E2", sequence: 2 },
  });
  return next.id;
}
void before(ensureAdminUser);
void after(() => db.$disconnect());

void it("persists a purchase-specific card rate with its charged total and net receivable without changing defaults", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const service = finance(tx, ADMIN.id);
    const options = await service.contractMaterialOptions();
    assert.equal(options.find((option) => option.id === stageId)?.track.name, "Robótica");
    const input = {
      ...values,
      material: {
        stageIds: [stageId],
        category: "ADULT" as const,
        payment: "INSTALLMENTS" as const,
        installmentCount: 6,
        quoteVersion: ADULT_VERSION,
        expectedTotalCents: 77305,
        cardFeeOverridePct: 5,
        priceOverrideCents: 70000,
        scholarshipPct: 50,
        scholarshipAgreement: "Metade do preço combinado",
      },
    };
    const contract = await service.createMonthlyContract(input);
    const detail = await service.readContract(contract.id, NOW);
    const order = detail.orders.find((item) => item.kind === "MATERIAL")!;
    assert.equal(order.material!.cardFeePct, 5);
    assert.equal(order.material!.cardFeeCents, 1842);
    assert.equal(order.material!.chargedAmountCents, 36842);
    assert.equal(order.material!.quotedInstallments, 6);
    assert.equal(order.material!.quotedInstallmentCents, 6140);
    assert.deepEqual(
      order.installments.map((item) => item.amountCents),
      [35000],
    );
    assert.equal((await service.readMaterialPrice())!.cardFeeRates["6"], 10);
    const replay = await service.createMonthlyContract(input);
    assert.equal(replay.id, contract.id);
    await assert.rejects(
      service.createMonthlyContract({
        ...input,
        commandId: randomUUID(),
        material: { ...input.material, expectedTotalCents: 81600 },
      }),
      /preço do material mudou/u,
    );
  });
});

void it("accepts a zero card rate on a later acquisition without changing the configured rate", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const service = finance(tx, ADMIN.id);
    const material = {
      stageIds: [stageId],
      category: "ADULT" as const,
      payment: "CASH" as const,
      installmentCount: 1,
      quoteVersion: ADULT_VERSION,
      expectedTotalCents: 73440,
    };
    const contract = await service.createMonthlyContract({ ...values, material });
    const added = await service.addContractMaterial({
      commandId: randomUUID(),
      contractId: contract.id,
      firstDueDate: "2026-02-28",
      material: {
        ...material,
        stageIds: [await nextStage(tx, stageId)],
        payment: "INSTALLMENTS",
        installmentCount: 4,
        cardFeeOverridePct: 0,
      },
    });
    const detail = await service.readContract(contract.id, NOW);
    const order = detail.orders.find((item) => item.id === added.orderId)!;
    assert.equal(order.material!.cardFeePct, 0);
    assert.equal(order.material!.cardFeeCents, 0);
    assert.equal(order.material!.chargedAmountCents, 73440);
    assert.equal(order.material!.quotedInstallmentCents, 18360);
    assert.deepEqual(
      order.installments.map((item) => item.amountCents),
      [73440],
    );
    assert.equal((await service.readMaterialPrice())!.cardFeeRates["6"], 10);
  });
});

void it("keeps card installments as terms and creates one net receivable with stable prices and retry safety", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const service = finance(tx, ADMIN.id);
    const input = {
      ...values,
      material: {
        stageIds: [stageId],
        category: "ADULT" as const,
        payment: "INSTALLMENTS" as const,
        installmentCount: 6,
        quoteVersion: ADULT_VERSION,
        expectedTotalCents: 81600,
      },
    };
    const contract = await service.createMonthlyContract(input);
    const detail = await service.readContract(contract.id, NOW);
    assert.equal(detail.materialAmountCents, 73440);
    const book = detail.orders.find((order) => order.kind === "MATERIAL")!;
    assert.equal(book.installments.length, 1);
    assert.deepEqual(detail.paymentProgress, { paid: 0, total: 12, waived: 0, cancelled: 0 });
    const [preview] = await service.previewPayments(
      { date: "2026-02-02", items: [{ installmentId: book.installments[0]!.id }] },
      NOW,
    );
    const late = preview!.line!;
    assert.equal(late.quote.newInterestCents, 0);
    assert.equal(late.quote.discountCents, 0);
    assert.deepEqual(late.materialReceipt, {
      name: "Essentials 1",
      chargedCents: 81600,
      feeCents: 8160,
      netCents: 73440,
    });
    assert.equal(detail.principalAmountCents, 300000);
    assert.deepEqual(
      detail.calendar.slice(0, 3).map((row) => [row.dueDate, row.tuitionCents, row.materialCents]),
      [
        ["2026-01-31", 25000, 73440],
        ["2026-02-28", 25000, 0],
        ["2026-03-31", 25000, 0],
      ],
    );
    assert.equal(detail.calendar[6]!.materialCents, 0);
    const pendingSummary = await service.studentSummary({ studentId: values.studentId, now: NOW });
    assert.deepEqual(
      pendingSummary.contracts[0]!.schedules.find((row) => row.kind === "MATERIAL")!.collection,
      {
        receivedCents: 0,
        balanceCents: 73440,
        paidCount: 0,
        waivedCount: 0,
        overdueCount: 1,
        count: 1,
      },
    );
    await tx.financeSettings.update({
      where: { id: "singleton" },
      data: { adultMaterialInstallmentCents: 15000 },
    });
    const replay = await service.createMonthlyContract(input);
    assert.equal(replay.id, contract.id);
    assert.equal(replay.materialAmountCents, 73440);
    assert.equal(
      await tx.materialOrder.count({ where: { order: { contractId: contract.id } } }),
      1,
    );
    await assert.rejects(
      service.createMonthlyContract({ ...input, commandId: randomUUID() }),
      /preço do material mudou/,
    );
    assert.equal(await tx.contract.count({ where: { studentId: values.studentId } }), 1);
    // Same total, different installment schedule must also invalidate the quote.
    await tx.financeSettings.update({
      where: { id: "singleton" },
      data: { adultMaterialInstallments: 3, adultMaterialInstallmentCents: 27200 },
    });
    await assert.rejects(
      service.createMonthlyContract({ ...input, commandId: randomUUID() }),
      /preço do material mudou/,
    );
    const renewal = await service.createMonthlyContract({
      ...values,
      commandId: randomUUID(),
      renewedFromId: contract.id,
      startsOn: "2027-02-01",
      firstDueDate: "2027-02-28",
    });
    assert.equal(renewal.materialAmountCents, 0);
    assert.deepEqual(renewal.materials, []);
    const receipt = {
      operationId: randomUUID(),
      date: "2026-02-02",
      method: "RECURRING_CREDIT" as const,
      receipts: [
        {
          commandId: randomUUID(),
          payerId: values.payerId,
          amountCents: 73440,
          allocations: [
            { installmentId: book.installments[0]!.id, amountCents: 73440, version: late.version },
          ],
        },
      ],
    };
    // Agreeing the sale did not record money. The full net is collected only now.
    assert.equal(
      await tx.paymentAllocation.count({ where: { installmentId: book.installments[0]!.id } }),
      0,
    );
    const received = await service.confirmPayments(receipt, NOW);
    assert.equal(received[0]!.amountCents, 73440);
    assert.deepEqual(await service.confirmPayments(receipt, NOW), received);
    assert.equal(
      await tx.paymentAllocation.count({ where: { installmentId: book.installments[0]!.id } }),
      1,
    );
    const paid = await service.readContract(contract.id, NOW);
    const paidBook = paid.orders.find((order) => order.kind === "MATERIAL")!;
    assert.equal(paidBook.installments[0]!.balanceCents, 0);
    assert.equal(paidBook.installments[0]!.paidCents, 73440);
    const paidSummary = await service.studentSummary({ studentId: values.studentId, now: NOW });
    assert.deepEqual(
      paidSummary.contracts
        .find((row) => row.id === contract.id)!
        .schedules.find((row) => row.kind === "MATERIAL")!.collection,
      {
        receivedCents: 73440,
        balanceCents: 0,
        paidCount: 1,
        waivedCount: 0,
        overdueCount: 0,
        count: 1,
      },
    );
    assert.deepEqual(paid.paymentProgress, { paid: 0, total: 12, waived: 0, cancelled: 0 });
  });
});

void it("charges the cash price once and never grants tuition punctuality discount on the book", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const service = finance(tx, ADMIN.id);
    const contract = await service.createMonthlyContract({
      ...values,
      material: {
        stageIds: [stageId],
        category: "CHILD",
        payment: "CASH",
        installmentCount: 1,
        quoteVersion: CHILD_VERSION,
        expectedTotalCents: 66420,
      },
    });
    const detail = await service.readContract(contract.id, NOW);
    const material = detail.orders.find((order) => order.kind === "MATERIAL")!;
    assert.equal(material.totalCents, 66420);
    assert.equal(material.installments.length, 1);
    assert.equal(material.installments[0]!.dueDate, "2026-01-31");
    const installmentId = material.installments[0]!.id;
    const [preview] = await service.previewPayments(
      { date: "2026-01-31", items: [{ installmentId }] },
      NOW,
    );
    const line = preview!.line!;
    assert.equal(line.quote.balanceCents, 66420);
    assert.equal(line.quote.discountCents, 0);
    assert.equal(line.materialReceipt?.feeCents, 0);
    const ledger = await service.installments(
      { view: "all", page: 1, pageSize: 25, studentId: values.studentId },
      new Date("2026-01-31T12:00:00Z"),
    );
    assert.equal(ledger.view, "all");
    assert.ok("rows" in ledger);
    assert.equal(
      ledger.rows.find((row) => row.installmentId === installmentId)!.onTimeAmountCents,
      null,
    );
    await tx.installment.updateMany({
      where: { order: { contractId: contract.id, kind: "TUITION" } },
      data: {
        waivedAt: NOW,
        waivedReason: "Mensalidades dispensadas no cenário de cobrança do material",
      },
    });
    const overdue = await service.listContracts({
      page: 1,
      studentId: values.studentId,
      status: "INADIMPLENTE",
      now: NOW,
    });
    // A late book counts too, with no tuition left to pay.
    assert.deepEqual(
      overdue.rows.map((row) => [row.id, row.overdueTodayCents]),
      [[contract.id, 66_420]],
    );
    const studentFinance = await service.studentSummary({ studentId: values.studentId, now: NOW });
    assert.equal(studentFinance.overdueCents, 66420);
    // Closing educational service does not forgive or prevent collection of the acquired book.
    const termination = await service.previewTermination(contract.id, NOW);
    await service.confirmTermination(
      {
        contractId: contract.id,
        commandId: randomUUID(),
        version: termination.version,
        feePct: 0,
        retainedChargesCents: 0,
        dueDate: "2026-02-02",
        enrollmentIds: [],
        reason: "Encerramento do serviço preservando a cobrança do livro adquirido.",
        acknowledged: true,
      },
      NOW,
    );
    const [afterTermination] = await service.previewPayments(
      { date: "2026-02-02", items: [{ installmentId }] },
      NOW,
    );
    assert.equal(afterTermination!.line!.quote.balanceCents, 66420);
  });
});

void it("adds only one receivable on the contract day for a later card acquisition", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const service = finance(tx, ADMIN.id);
    const contract = await service.createMonthlyContract({
      ...values,
      material: {
        stageIds: [stageId],
        category: "ADULT",
        payment: "CASH",
        installmentCount: 1,
        quoteVersion: ADULT_VERSION,
        expectedTotalCents: 73440,
      },
    });
    const acquisition = {
      commandId: randomUUID(),
      contractId: contract.id,
      firstDueDate: "2026-02-28",
      material: {
        stageIds: [await nextStage(tx, stageId)],
        category: "ADULT" as const,
        payment: "INSTALLMENTS" as const,
        installmentCount: 6,
        quoteVersion: ADULT_VERSION,
        expectedTotalCents: 81600,
      },
    };
    const added = await service.addContractMaterial(acquisition);
    assert.deepEqual(await service.addContractMaterial(acquisition), added);
    const detail = await service.readContract(contract.id, NOW);
    assert.deepEqual(
      detail.orders
        .find((order) => order.id === added.orderId)!
        .installments.slice(0, 3)
        .map((row) => row.dueDate),
      ["2026-02-28"],
    );
    await assert.rejects(
      service.addContractMaterial({
        ...acquisition,
        material: { ...acquisition.material, payment: "CASH", expectedTotalCents: 73440 },
      }),
      /dados diferentes/,
    );
    assert.equal(
      await tx.materialOrder.count({ where: { order: { contractId: contract.id } } }),
      2,
    );
  });
});

void it("sells two books together over six agreed card installments with one net repasse", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const stage = await tx.stage.findUniqueOrThrow({ where: { id: stageId } });
    const second = await tx.stage.create({
      data: { trackId: stage.trackId, name: "Essentials 2", internalCode: "E2", sequence: 2 },
    });
    const service = finance(tx, ADMIN.id);
    for (const price of [
      {
        category: "ADULT" as const,
        version: ADULT_VERSION,
        gross: 163200,
        fee: 16320,
        net: 146880,
        unit: 13600,
      },
      {
        category: "CHILD" as const,
        version: CHILD_VERSION,
        gross: 147600,
        fee: 14760,
        net: 132840,
        unit: 12300,
      },
    ]) {
      // Each price sells the same two books, so each needs its own student.
      const student = await tx.student.create({
        data: { fullName: `Material student ${price.category}`, status: "ACTIVE" },
      });
      const contract = await service.createMonthlyContract({
        ...values,
        studentId: student.id,
        commandId: randomUUID(),
        material: {
          stageIds: [stageId, second.id],
          category: price.category,
          payment: "INSTALLMENTS",
          installmentCount: 6,
          quoteVersion: price.version,
          expectedTotalCents: price.gross,
        },
      });
      const detail = await service.readContract(contract.id, NOW);
      const books = detail.orders.filter((row) => row.kind === "MATERIAL");
      assert.equal(books.length, 1);
      assert.deepEqual(
        books[0]!.material!.items.map((item) => item.name),
        ["Essentials 1", "Essentials 2"],
      );
      assert.equal(books[0]!.material!.quotedInstallments, 6);
      assert.equal(books[0]!.material!.quotedInstallmentCents, price.unit * 2);
      assert.equal(books[0]!.material!.cardFeeCents, price.fee);
      assert.equal(books[0]!.installments.length, 1);
      assert.equal(books[0]!.installments[0]!.amountCents, price.net);
      const installmentId = books[0]!.installments[0]!.id;
      const [preview] = await service.previewPayments(
        { date: "2026-02-02", items: [{ installmentId }] },
        NOW,
      );
      const line = preview!.line!;
      await service.confirmPayments(
        {
          operationId: randomUUID(),
          method: "RECURRING_CREDIT",
          date: "2026-02-02",
          receipts: [
            {
              commandId: randomUUID(),
              payerId: values.payerId,
              amountCents: price.net,
              allocations: [{ installmentId, amountCents: price.net, version: line.version }],
            },
          ],
        },
        NOW,
      );
      const summary = await service.studentSummary({ studentId: student.id, now: NOW });
      const sale = summary.contracts
        .find((row) => row.id === contract.id)!
        .schedules.find((row) => row.kind === "MATERIAL")!;
      assert.equal(sale.collection.balanceCents, 0);
      assert.equal(sale.collection.receivedCents, price.net);
      assert.equal(sale.collection.paidCount, 1);
    }
  });
});

void it("allows three books in one sale without generating three school receivables", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const stage = await tx.stage.findUniqueOrThrow({ where: { id: stageId } });
    const other = await Promise.all(
      [2, 3].map((sequence) =>
        tx.stage.create({
          data: {
            trackId: stage.trackId,
            name: `Book ${sequence}`,
            internalCode: `B${sequence}`,
            sequence,
          },
        }),
      ),
    );
    const service = finance(tx, ADMIN.id);
    const contract = await service.createMonthlyContract({
      ...values,
      material: {
        stageIds: [stageId, ...other.map((row) => row.id)],
        category: "ADULT",
        payment: "INSTALLMENTS",
        installmentCount: 6,
        quoteVersion: ADULT_VERSION,
        expectedTotalCents: 244800,
      },
    });
    const detail = await service.readContract(contract.id, NOW);
    const sale = detail.orders.filter((row) => row.kind === "MATERIAL");
    assert.equal(sale.length, 1);
    assert.equal(sale[0]!.material!.items.length, 3);
    assert.equal(sale[0]!.material!.quotedInstallments, 6);
    assert.equal(sale[0]!.installments.length, 1);
    assert.equal(sale[0]!.totalCents, 220320);
  });
});

for (const scheduleType of ["REGULAR", "PERSONALIZED"] as const) {
  void it(`uses the ${scheduleType} stage end instead of contract duration for material attention`, async () => {
    await scenario(async (tx, { stageId, values }) => {
      const stage = await tx.stage.findUniqueOrThrow({ where: { id: stageId } });
      const next = await tx.stage.create({
        data: { trackId: stage.trackId, name: "Essentials 2", internalCode: "E2", sequence: 2 },
      });
      const semester = await tx.period.create({
        data: {
          name: randomUUID(),
          startDate: new Date("2026-01-01"),
          // The semester outlives the stage schedule: only the schedule decides material timing.
          endDate: new Date("2026-06-30"),
        },
      });
      const group = await tx.class.create({
        data: {
          internalCode: randomUUID(),
          portalClassName: "Material planning",
          teacherId: ADMIN.id,
          scheduleType,
          format: "IN_PERSON",
          sharedStageId: scheduleType === "REGULAR" ? stageId : null,
          semesterId: semester.id,
          year: 2026,
          capacity: 20,
        },
      });
      const enrollment = await tx.enrollment.create({
        data: {
          studentId: values.studentId,
          classId: group.id,
          entryDate: new Date("2026-01-01"),
          progressRecords: { create: { stageId, startDate: new Date("2026-01-01") } },
        },
        include: { progressRecords: true },
      });
      const plan = await tx.stagePlan.create({
        data: {
          classId: scheduleType === "REGULAR" ? group.id : null,
          studentId: scheduleType === "PERSONALIZED" ? values.studentId : null,
          stageId,
          plannedStartOn: new Date("2026-01-01"),
          plannedEndOn: new Date("2026-02-28"),
          createdById: ADMIN.id,
        },
      });
      let advance: { id: string } | undefined;
      if (scheduleType === "PERSONALIZED")
        await tx.pedagogicalProgress.update({
          where: { id: enrollment.progressRecords[0]!.id },
          data: { stagePlanId: plan.id },
        });
      else {
        await tx.semesterPlacement.create({
          data: {
            semesterId: semester.id,
            studentId: values.studentId,
            trackId: stage.trackId,
            stageId,
            sourceEnrollmentId: enrollment.id,
            sourceProgressId: enrollment.progressRecords[0]!.id,
            mode: "ENTRY",
            effectiveDate: new Date("2026-01-01"),
            recordedById: ADMIN.id,
          },
        });
        const withoutDestination = await finance(tx, ADMIN.id).studentSummary({
          studentId: values.studentId,
          now: NOW,
        });
        assert.equal(withoutDestination.materialNeeds.length, 1);
        assert.equal(withoutDestination.materialNeeds[0]!.nextStage, next.name);
        assert.equal(withoutDestination.materialNeeds[0]!.stagePending, false);
        // Far from seeded periods, which would collide with the no-overlap constraint.
        const nextSemester = await tx.period.create({
          data: {
            name: randomUUID(),
            startDate: new Date("2035-07-01"),
            endDate: new Date("2035-12-31"),
          },
        });
        advance = await tx.semesterPlacement.create({
          data: {
            semesterId: nextSemester.id,
            studentId: values.studentId,
            trackId: stage.trackId,
            stageId: next.id,
            sourceEnrollmentId: enrollment.id,
            sourceProgressId: enrollment.progressRecords[0]!.id,
            mode: "ADVANCE",
            recordedById: ADMIN.id,
          },
        });
      }
      const service = finance(tx, ADMIN.id);
      const contract = await service.createMonthlyContract({
        ...values,
        material: {
          stageIds: [stageId],
          category: "ADULT",
          payment: "CASH",
          installmentCount: 1,
          quoteVersion: ADULT_VERSION,
          expectedTotalCents: 73440,
        },
      });
      const summary = await service.studentSummary({ studentId: values.studentId, now: NOW });
      assert.equal(summary.materialNeeds.length, 1);
      assert.equal(summary.materialNeeds[0]!.plannedEndOn, "2026-02-28");
      assert.equal(summary.materialNeeds[0]!.nextStage, "Essentials 2");
      const listing = (followUp = false): ReturnType<typeof service.listEnrollments> =>
        service.listEnrollments({
          page: 1,
          followUp,
          studentId: values.studentId,
          now: NOW,
        });
      const statusOf = async (followUp = false): Promise<string | undefined> => {
        const result = await listing(followUp);
        return result.rows[0]?.materialOutlook?.[0]?.status;
      };
      const actionableCount = async (): Promise<number> => {
        const result = await listing(true);
        // The filter of books to buy keeps exactly who the line tells to buy one.
        const toBuy = await service.listEnrollments({
          page: 1,
          materialState: "PLANNED",
          studentId: values.studentId,
          now: NOW,
        });
        assert.equal(toBuy.total, result.total);
        return result.total;
      };
      assert.equal(await statusOf(true), "ACQUIRE");
      assert.equal(await actionableCount(), 1);
      if (advance) {
        // A placement in the same stage is a planned repeat: no new book to negotiate.
        await tx.semesterPlacement.update({ where: { id: advance.id }, data: { stageId } });
        assert.equal(await statusOf(), "REPEAT");
        const repeating = await service.studentSummary({
          studentId: values.studentId,
          now: NOW,
        });
        assert.deepEqual(repeating.materialNeeds, []);
        await tx.semesterPlacement.update({
          where: { id: advance.id },
          data: { stageId: next.id },
        });
      }
      await tx.stage.update({ where: { id: next.id }, data: { deletedAt: NOW } });
      // The end of the track needs no decision, whatever the schedule type.
      assert.equal(await statusOf(), "TRACK_END");
      assert.equal(await actionableCount(), 0);
      await tx.stage.update({ where: { id: next.id }, data: { deletedAt: null } });
      const moveEnd = (end: string): Promise<object> =>
        tx.stagePlan.update({ where: { id: plan.id }, data: { plannedEndOn: new Date(end) } });
      // Reaching the end of the schedule without passing grades keeps the same book.
      await moveEnd("2026-01-31");
      const assessment = await tx.stageAssessment.create({
        data: {
          studentId: values.studentId,
          stageId,
          startedOn: new Date("2026-01-01"),
          createdById: ADMIN.id,
          grades: {
            create: (["ORAL", "LISTENING", "WRITTEN", "PARTICIPATION"] as const).map(
              (competence, index) => ({
                phase: "BLOCK_ONE" as const,
                competence,
                score: index === 0 ? 40 : 80,
                assessedOn: new Date("2026-01-20"),
                recordedById: ADMIN.id,
              }),
            ),
          },
        },
      });
      await tx.assessmentGrade.createMany({
        data: (["ORAL", "LISTENING", "WRITTEN", "PARTICIPATION"] as const).map((competence) => ({
          assessmentId: assessment.id,
          phase: "BLOCK_TWO" as const,
          competence,
          score: 70,
          assessedOn: new Date("2026-01-30"),
          recordedById: ADMIN.id,
        })),
      });
      await tx.pedagogicalProgress.update({
        where: { id: enrollment.progressRecords[0]!.id },
        data: { assessmentId: assessment.id },
      });
      assert.equal(await statusOf(), "REPEAT");
      assert.equal(await actionableCount(), 0);
      await tx.pedagogicalProgress.update({
        where: { id: enrollment.progressRecords[0]!.id },
        data: { assessmentId: null },
      });
      await moveEnd("2026-06-01");
      const coveredSummary = await service.studentSummary({
        studentId: values.studentId,
        now: NOW,
      });
      assert.deepEqual(coveredSummary.materialNeeds, []);
      assert.equal(await statusOf(), "LATER");
      assert.equal(await actionableCount(), 0);
      await moveEnd("2026-02-28");
      // Agreeing the next book is enough: an unpaid sale must not prompt a duplicate purchase.
      await service.addContractMaterial({
        commandId: randomUUID(),
        contractId: contract.id,
        firstDueDate: "2026-02-28",
        material: {
          stageIds: [next.id],
          category: "ADULT",
          payment: "INSTALLMENTS",
          installmentCount: 6,
          quoteVersion: ADULT_VERSION,
          expectedTotalCents: 81600,
        },
      });
      const covered = await service.studentSummary({ studentId: values.studentId, now: NOW });
      assert.deepEqual(covered.materialNeeds, []);
      assert.equal(await statusOf(), "AWAITING_PAYMENT");
      assert.equal(await actionableCount(), 0);
      assert.equal(
        covered.contracts[0]!.schedules.find((row) => row.kind === "MATERIAL")!.collection
          .receivedCents,
        0,
      );
      // The first payment, even a partial one, turns the receivable into an acquired book.
      const nextSale = await tx.order.findFirstOrThrow({
        where: {
          contractId: contract.id,
          kind: "MATERIAL",
          material: { items: { some: { stageId: next.id } } },
        },
        include: { installments: true },
      });
      const entry = await tx.paymentEntry.create({
        data: { payerId: values.payerId, date: NOW, amountCents: 1000, method: "PIX" },
      });
      await tx.paymentAllocation.create({
        data: {
          paymentEntryId: entry.id,
          installmentId: nextSale.installments[0]!.id,
          amountCents: 1000,
        },
      });
      assert.equal(await statusOf(), "ACQUIRED");
      assert.equal(await actionableCount(), 0);
    });
  });
}

void it("persists a negotiated total and tracks material across renewal, including a stage without a class", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const first = await tx.stage.findUniqueOrThrow({ where: { id: stageId } });
    const second = await tx.stage.create({
      data: { trackId: first.trackId, name: "Essentials 2", internalCode: "E2", sequence: 2 },
    });
    const third = await tx.stage.create({
      data: { trackId: first.trackId, name: "Transitions 1", internalCode: "T1", sequence: 3 },
    });
    const semester = await tx.period.create({
      data: {
        name: randomUUID(),
        startDate: new Date("2026-01-01"),
        endDate: new Date("2026-06-30"),
      },
    });
    await tx.semesterPlacement.create({
      data: {
        semesterId: semester.id,
        studentId: values.studentId,
        trackId: first.trackId,
        stageId,
        mode: "ENTRY",
        recordedById: ADMIN.id,
      },
    });
    const service = finance(tx, ADMIN.id);
    const empty = await service.studentMaterials({ studentId: values.studentId, now: NOW });
    assert.equal(empty.current[0]!.id, stageId);
    assert.equal(empty.current[0]!.acquired, false);
    assert.equal(empty.suggestedStageId, stageId);
    const initial = await service.createMonthlyContract({
      ...values,
      material: {
        stageIds: [stageId, second.id],
        category: "ADULT",
        payment: "INSTALLMENTS",
        installmentCount: 6,
        quoteVersion: ADULT_VERSION,
        expectedTotalCents: 163200,
        priceOverrideCents: 150001,
      },
    });
    const detail = await service.readContract(initial.id, NOW);
    const order = detail.orders.find((row) => row.kind === "MATERIAL")!;
    assert.equal(order.material!.chargedAmountCents, 166668);
    assert.equal(order.material!.quotedInstallments, 6);
    assert.equal(order.material!.quotedInstallmentCents, 27778);
    assert.equal(order.installments.length, 1);
    assert.equal(order.totalCents, 150001);
    const pricedMaterial = await tx.materialOrder.findUniqueOrThrow({
      where: { orderId: order.id },
    });
    assert.equal(pricedMaterial.priceOverrideCents, 150001);
    assert.equal((await service.readMaterialPrice())!.adult.cashCents, 73440);
    const renewed = await service.createMonthlyContract({
      ...values,
      commandId: randomUUID(),
      renewedFromId: initial.id,
      startsOn: "2027-02-01",
      firstDueDate: "2027-02-28",
    });
    // The open receivable already sold both books: the renewal must not charge them again.
    assert.equal(renewed.materialAmountCents, 0);
    const status = await service.studentMaterials({ studentId: values.studentId, now: NOW });
    assert.equal(status.acquiredCount, 2);
    assert.equal(status.current[0]!.acquired, false);
    assert.equal(status.current[0]!.awaitingPayment, true);
    assert.equal(status.next[0]!.id, second.id);
    assert.equal(status.next[0]!.awaitingPayment, true);
    assert.equal(status.nextAcquisitions[0]!.id, third.id);
    assert.equal(status.nextAcquisitions[0]!.source, "SEQUENCE");
    assert.equal(status.acquisitions[0]!.installmentCount, 6);
    await service.addContractMaterial({
      commandId: randomUUID(),
      contractId: renewed.id,
      firstDueDate: "2027-02-28",
      material: {
        stageIds: [third.id],
        category: "ADULT",
        payment: "CASH",
        installmentCount: 1,
        quoteVersion: ADULT_VERSION,
        expectedTotalCents: 73440,
        priceOverrideCents: 70000,
      },
    });
    const covered = await service.studentMaterials({ studentId: values.studentId, now: NOW });
    assert.equal(covered.acquiredCount, 3);
    assert.deepEqual(covered.nextAcquisitions, []);
  });
});

void it("offers a book the previous contract only planned as a renewal suggestion until it is sold", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const service = finance(tx, ADMIN.id);
    const first = await tx.stage.findUniqueOrThrow({ where: { id: stageId } });
    const stageIds = [stageId];
    for (const sequence of [2, 3, 4]) {
      const stage = await tx.stage.create({
        data: {
          trackId: first.trackId,
          name: `Essentials ${sequence}`,
          internalCode: `E${sequence}`,
          sequence,
        },
      });
      stageIds.push(stage.id);
    }
    const [, second, third, fourth] = stageIds as [string, string, string, string];
    const terms = {
      category: "ADULT" as const,
      payment: "CASH" as const,
      installmentCount: 1,
      quoteVersion: ADULT_VERSION,
      expectedTotalCents: 73440,
    };
    // Contracts signed before every book became a charge hold rows like the second one.
    const contract = await service.createMonthlyContract({
      ...values,
      durationMonths: 12,
      books: [
        { stageId, acquisitionSemester: null, acquisition: { ...terms, stageIds: [stageId] } },
        { stageId: second, acquisitionSemester: 2, agreedPriceCents: 50000 },
      ],
    });
    const routed = createCaller({
      ...contextFor(ADMIN, NOW),
      db: tx as typeof tx & typeof db,
    }).finance;
    type Material = NonNullable<Awaited<ReturnType<typeof routed.renewalTerms>>["material"]>;
    const renewal = async (): Promise<Partial<Pick<Material, "stageIds" | "carriedBooks">>> => {
      const { material } = await routed.renewalTerms({ contractId: contract.id });
      return material ? { stageIds: material.stageIds, carriedBooks: material.carriedBooks } : {};
    };
    const carriedBooks = [{ stageId: second, agreedPriceCents: 50000 }];
    await assert.rejects(
      routed.createMonthlyContract({
        ...values,
        commandId: randomUUID(),
        renewedFromId: contract.id,
        startsOn: "2027-02-01",
        firstDueDate: "2027-02-28",
        books: [{ stageId: second, acquisitionSemester: null, agreedPriceCents: 50000 }],
      }),
      /Todo livro do contrato gera uma cobrança/u,
    );
    assert.deepEqual(await renewal(), { stageIds: [second, third], carriedBooks });
    // Tabs opened before the deploy read the length and the semesters of the planned books.
    const { material } = await routed.renewalTerms({ contractId: contract.id });
    assert.deepEqual(material?.acquisitionSemesters, [null, 2]);

    // With a class, the academic sequence alone would point to the first unsold book: the third.
    const semester = await tx.period.create({
      data: {
        name: randomUUID(),
        startDate: new Date("2026-01-01"),
        endDate: new Date("2026-06-30"),
      },
    });
    const group = await tx.class.create({
      data: {
        internalCode: randomUUID(),
        portalClassName: "Renewal suggestions",
        teacherId: ADMIN.id,
        scheduleType: "REGULAR",
        format: "IN_PERSON",
        sharedStageId: third,
        semesterId: semester.id,
        year: 2026,
        capacity: 20,
      },
    });
    const enrollment = await tx.enrollment.create({
      data: {
        studentId: values.studentId,
        classId: group.id,
        entryDate: new Date("2026-01-01"),
        progressRecords: { create: { stageId: third, startDate: new Date("2026-01-01") } },
      },
    });
    assert.deepEqual(await renewal(), { stageIds: [second, third], carriedBooks });
    await tx.enrollment.update({ where: { id: enrollment.id }, data: { deletedAt: NOW } });

    await service.addContractMaterial({
      commandId: randomUUID(),
      contractId: contract.id,
      firstDueDate: "2026-02-28",
      material: { ...terms, stageIds: [second], priceOverrideCents: 50000 },
    });
    assert.deepEqual(await renewal(), { stageIds: [third, fourth], carriedBooks: [] });
  });
});

void it("creates an initial contract without material and sells a book on it after the term", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const service = finance(tx, ADMIN.id);
    const contract = await service.createMonthlyContract(values);
    assert.deepEqual(contract.materials, []);
    const { contracts } = await service.studentSummary({ studentId: values.studentId, now: NOW });
    assert.equal(contracts[0]?.draftTerms?.withoutMaterial, true);
    assert.deepEqual(contracts[0]?.draftTerms?.materialInstallmentsCents, []);
    const sale = {
      contractId: contract.id,
      material: {
        stageIds: [stageId],
        category: "ADULT" as const,
        payment: "CASH" as const,
        installmentCount: 1,
        quoteVersion: ADULT_VERSION,
        expectedTotalCents: 73440,
      },
    };
    const planned = {
      ...sale,
      commandId: randomUUID(),
      firstDueDate: "2029-07-17",
      material: {
        ...sale.material,
        schedule: [
          { externalInstallments: 1, dueDate: "2029-07-17" },
          { externalInstallments: 1, dueDate: "2029-07-09" },
        ],
      },
    };
    await assert.rejects(service.addContractMaterial(planned), /ordem dos vencimentos/);
    planned.material.schedule[1]!.dueDate = "2029-08-09";
    const { orderId } = await service.addContractMaterial(planned);
    const lines = await tx.installment.findMany({
      where: { orderId },
      orderBy: { sequenceNumber: "asc" },
    });
    assert.deepEqual(
      lines.map((line) => line.dueDate.toISOString().slice(0, 10)),
      ["2029-07-17", "2029-08-09"],
    );
  });
});

void it("records bank installments on one receipt and keeps one material charge", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const credit = await tx.paymentMethod.findUniqueOrThrow({ where: { code: "CREDIT" } });
    assert.equal(credit.active, true);
    assert.equal(credit.allowsExternalInstallments, true);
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
        priceOverrideCents: 150000,
      },
    });
    const charge = await tx.installment.findFirstOrThrow({
      where: { order: { contractId: contract.id, kind: "MATERIAL" } },
    });
    const listed = await service.installments(
      { view: "all", page: 1, pageSize: 25, studentId: values.studentId },
      NOW,
    );
    if (listed.view !== "all") throw new Error("Expected individual charges");
    assert.deepEqual(listed.rows.find((row) => row.installmentId === charge.id)?.material, {
      name: "Essentials 1",
      payment: "INSTALLMENTS",
      installmentCount: 6,
    });
    const [preview] = await service.previewPayments(
      { date: "2026-02-02", items: [{ installmentId: charge.id }] },
      NOW,
    );
    assert.ok(preview?.line);
    assert.equal(preview.line.quote.receivedCents, 150000);
    const command = {
      operationId: randomUUID(),
      date: "2026-02-02",
      method: "CREDIT",
      receipts: [
        {
          commandId: randomUUID(),
          payerId: values.payerId,
          amountCents: 150000,
          externalInstallments: 6,
          cardFee: { pct: 10, bearer: "STUDENT" as const, feeCents: 16667 },
          allocations: [
            { installmentId: charge.id, amountCents: 150000, version: preview.line.version },
          ],
        },
      ],
    };
    await assert.rejects(
      service.confirmPayments(
        {
          ...command,
          method: "PIX",
          receipts: command.receipts.map(({ cardFee: _fee, ...receipt }) => receipt),
        },
        NOW,
      ),
      /não permite parcelamento por terceiros/,
    );
    assert.equal(await tx.paymentEntry.count({ where: { payerId: values.payerId } }), 0);
    const [receipt] = await service.confirmPayments(command, NOW);
    assert.ok(receipt);
    assert.equal(receipt.externalInstallments, 6);
    assert.equal(receipt.amountCents, 150000);
    const replay = await service.confirmPayments(command, NOW);
    assert.equal(replay[0]?.id, receipt.id);
    assert.equal(replay[0]?.externalInstallments, 6);
    assert.equal(await tx.paymentEntry.count({ where: { payerId: values.payerId } }), 1);
    assert.equal(await tx.installment.count({ where: { orderId: charge.orderId } }), 1);
    const allocation = await tx.paymentAllocation.findFirstOrThrow({
      where: { paymentEntryId: receipt.id },
    });
    assert.equal(allocation.amountCents, 150000);
    const chargedMaterial = await tx.materialOrder.findUniqueOrThrow({
      where: { orderId: charge.orderId },
    });
    assert.equal(chargedMaterial.chargedAmountCents, 166667);
  });
});

void it("reserves one book per semester and bills a deferred acquisition only once", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const service = finance(tx, ADMIN.id);
    const first = await tx.stage.findFirstOrThrow({ where: { id: stageId } });
    const second = await tx.stage.create({
      data: { trackId: first.trackId, name: "Essentials 2", internalCode: "E2", sequence: 2 },
    });
    const prices = (await service.readMaterialPrice())!;
    const terms = {
      stageIds: [stageId],
      category: "ADULT" as const,
      payment: "CASH" as const,
      installmentCount: 1,
      quoteVersion: prices.adult.version,
      expectedTotalCents: prices.adult.cashCents,
    };
    const contract = await service.createMonthlyContract({
      ...values,
      books: [
        { stageId, acquisitionSemester: null, acquisition: terms },
        { stageId: second.id, acquisitionSemester: 2 },
      ],
    });
    assert.equal(contract.plannedBooks?.length, 2);
    assert.equal(contract.materials.length, 1);
    const acquisition = {
      commandId: randomUUID(),
      contractId: contract.id,
      firstDueDate: "2026-07-31",
      material: { ...terms, stageIds: [second.id] },
    };
    const added = await service.addContractMaterial(acquisition);
    assert.deepEqual(await service.addContractMaterial(acquisition), added);
    await assert.rejects(
      service.addContractMaterial({ ...acquisition, commandId: randomUUID() }),
      /já foi adquirido/,
    );
    const detail = await service.readContract(contract.id, NOW);
    assert.equal(detail.orders.filter((order) => order.kind === "MATERIAL").length, 2);
  });
});

for (const timing of ["at signing", "after signing"] as const) {
  void it(`validates a book receipt ${timing} using the request clock`, async (context) => {
    context.mock.timers.enable({ apis: ["Date"], now: new Date("2026-02-04T12:00:00Z") });
    await scenario(async (tx, { stageId, values }) => {
      const service = finance(tx, ADMIN.id);
      const price = (await service.readMaterialPrice())!.adult;
      const material = {
        stageIds: [stageId],
        category: "ADULT" as const,
        payment: "CASH" as const,
        installmentCount: 1,
        quoteVersion: price.version,
        expectedTotalCents: price.cashCents,
        receivedMethod: "PIX",
      };
      if (timing === "at signing") {
        await assert.rejects(
          service.createMonthlyContract(
            {
              ...values,
              books: [{ stageId, acquisitionSemester: null, acquisition: material }],
            },
            new Date("2025-12-31T12:00:00Z"),
          ),
          /Data futura não é permitida/,
        );
      } else {
        const contract = await service.createMonthlyContract(values);
        await assert.rejects(
          service.addContractMaterial(
            {
              commandId: randomUUID(),
              contractId: contract.id,
              firstDueDate: "2026-02-03",
              material,
            },
            NOW,
          ),
          /Data futura não é permitida/,
        );
      }
      assert.equal(await tx.paymentEntry.count({ where: { payerId: values.payerId } }), 0);
    });
  });
}

void it("creates open receivables at signing and receives later books once on their actual payment date", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const service = finance(tx, ADMIN.id);
    const stage = await tx.stage.findUniqueOrThrow({ where: { id: stageId } });
    const later = [];
    for (const sequence of [2, 3])
      later.push(
        await tx.stage.create({
          data: {
            trackId: stage.trackId,
            name: "Book " + sequence,
            internalCode: "BOOK" + sequence,
            sequence,
          },
        }),
      );
    const price = (await service.readMaterialPrice())!.adult;
    const terms = {
      stageIds: [stageId],
      category: "ADULT" as const,
      payment: "CASH" as const,
      installmentCount: 1,
      quoteVersion: price.version,
      expectedTotalCents: price.cashCents,
      receivedMethod: "PIX",
    };
    const input = {
      ...values,
      durationMonths: 18,
      books: [
        {
          stageId,
          acquisitionSemester: null,
          acquisition: {
            ...terms,
            receivedMethod: undefined,
            firstDueDate: "2026-01-31",
            schedule: [
              { method: "PIX", externalInstallments: 1 },
              { method: "CREDIT", externalInstallments: 3 },
              { method: "PIX", externalInstallments: 1 },
            ],
          },
        },
        { stageId: later[0]!.id, acquisitionSemester: 2, agreedPriceCents: 50000 },
        { stageId: later[1]!.id, acquisitionSemester: null, agreedPriceCents: 50000 },
      ],
    };
    const contract = await service.createMonthlyContract(input);
    await service.createMonthlyContract(input);
    assert.equal(await tx.paymentEntry.count({ where: { payerId: values.payerId } }), 0);
    assert.equal(contract.materials.length, 1);
    const lines = await tx.installment.findMany({
      where: { order: { contractId: contract.id, kind: "MATERIAL" } },
      orderBy: { sequenceNumber: "asc" },
    });
    assert.deepEqual(
      lines.map((line) => [line.plannedMethod, line.dueDate.toISOString().slice(0, 10)]),
      [
        ["PIX", "2026-01-31"],
        ["CREDIT", "2026-02-28"],
        ["PIX", "2026-03-31"],
      ],
    );
    assert.equal(
      lines.reduce((sum, line) => sum + line.amountCents, 0),
      price.cashCents,
    );
    const credit = lines[1]!;
    assert.equal(credit.plannedExternalInstallments, 3);
    assert.equal(Number(credit.plannedCardFeePct), 10);
    assert.ok(credit.plannedCardFeeCents! > 0);
    const preview = await service.previewPayments(
      { date: "2026-02-02", items: [{ installmentId: credit.id }] },
      NOW,
    );
    assert.equal(
      preview[0]?.line?.materialReceipt?.chargedCents,
      credit.amountCents + credit.plannedCardFeeCents!,
    );
    for (const [index, book] of later.entries()) {
      const payment = {
        commandId: randomUUID(),
        contractId: contract.id,
        semester: index + 2,
        firstDueDate: "2026-02-03",
        material: { ...terms, stageIds: [book.id], priceOverrideCents: 50000 },
      };
      const saved = await service.addContractMaterial(payment);
      assert.deepEqual(await service.addContractMaterial(payment), saved);
      await assert.rejects(
        service.addContractMaterial({ ...payment, commandId: randomUUID() }),
        /já foi adquirido/,
      );
    }
    const payments = await tx.paymentEntry.findMany({
      where: { payerId: values.payerId },
      orderBy: { date: "asc" },
    });
    assert.deepEqual(
      payments.map((payment) => [
        payment.method,
        payment.amountCents,
        payment.date.toISOString().slice(0, 10),
      ]),
      [
        ["PIX", 50000, "2026-02-03"],
        ["PIX", 50000, "2026-02-03"],
      ],
    );
    const materials = await service.studentMaterials({
      studentId: values.studentId,
      now: new Date("2026-02-04T14:00:00Z"),
    });
    assert.equal(materials.acquisitions.length, 3);
    assert.equal(materials.openMaterialRows.length, 3);
    assert.equal(materials.acquisitions.filter((order) => order.balanceCents === 0).length, 2);
  });
});

void it("counts formation material coverage only once the book receivable is paid", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const service = finance(tx, ADMIN.id);
    const { trackId } = await tx.stage.findUniqueOrThrow({ where: { id: stageId } });
    const second = await tx.stage.create({
      data: { trackId, name: "Essentials 2", internalCode: "E2", sequence: 2 },
    });
    const other = await tx.student.create({
      data: { fullName: "Another student with the same payer" },
    });
    const contract = await service.createMonthlyContract({
      ...values,
      material: {
        stageIds: [stageId, second.id],
        category: "ADULT",
        payment: "CASH",
        installmentCount: 1,
        quoteVersion: ADULT_VERSION,
        expectedTotalCents: 146880,
      },
    });
    const order = await tx.order.findFirstOrThrow({
      where: { contractId: contract.id, kind: "MATERIAL" },
      include: { installments: true },
    });
    const installment = order.installments[0]!;
    const read = (): ReturnType<typeof readMaterialCoverage> =>
      readMaterialCoverage(tx, [values.studentId, other.id]);
    const acquired = async (): Promise<Set<string> | undefined> => {
      const stages = await readAcquiredStages(tx, [values.studentId]);
      return stages.get(values.studentId);
    };

    // Open receivable: planned, not acquired, and still never sold twice.
    const open = await read();
    assert.deepEqual(open.get(values.studentId)?.paid, new Set());
    assert.deepEqual(open.get(values.studentId)?.awaitingPayment, new Set([stageId, second.id]));
    assert.deepEqual(soldStages(open.get(values.studentId)), new Set([stageId, second.id]));
    assert.equal(open.has(other.id), false);

    // Partly paid.
    const entry = await tx.paymentEntry.create({
      data: { payerId: values.payerId, date: NOW, amountCents: 1000, method: "PIX" },
    });
    const allocation = await tx.paymentAllocation.create({
      data: { paymentEntryId: entry.id, installmentId: installment.id, amountCents: 1000 },
    });
    assert.deepEqual(await acquired(), new Set([stageId, second.id]));

    // Fully reversed: back to awaiting payment.
    const reversal = await tx.paymentReversal.create({
      data: {
        commandId: randomUUID(),
        commandFingerprint: "test",
        paymentEntryId: entry.id,
        kind: "REFUND",
        occurredOn: NOW,
        amountCents: 1000,
        createdById: ADMIN.id,
      },
    });
    await tx.paymentReversalAllocation.create({
      data: {
        paymentReversalId: reversal.id,
        paymentAllocationId: allocation.id,
        amountCents: 1000,
      },
    });
    assert.deepEqual(await acquired(), new Set());
    const reversed = await read();
    assert.deepEqual(
      reversed.get(values.studentId)?.awaitingPayment,
      new Set([stageId, second.id]),
    );

    // Settled in full.
    const full = await tx.paymentEntry.create({
      data: {
        payerId: values.payerId,
        date: NOW,
        amountCents: installment.amountCents,
        method: "PIX",
      },
    });
    await tx.paymentAllocation.create({
      data: {
        paymentEntryId: full.id,
        installmentId: installment.id,
        amountCents: installment.amountCents,
      },
    });
    assert.deepEqual(await acquired(), new Set([stageId, second.id]));
    await tx.paymentAllocation.updateMany({
      where: { installmentId: installment.id },
      data: { deletedAt: NOW },
    });

    // Waived: nothing left to collect.
    await tx.installment.update({
      where: { id: installment.id },
      data: { waivedAt: NOW, waivedReason: "Cortesia" },
    });
    assert.deepEqual(await acquired(), new Set([stageId, second.id]));

    // Older single-book order, with a planned second book: only the sold stage counts.
    await tx.materialOrderItem.deleteMany({ where: { orderId: order.id } });
    await tx.contractBook.upsert({
      where: { contractId_semester: { contractId: contract.id, semester: 2 } },
      create: { contractId: contract.id, semester: 2, stageId: second.id, acquisitionSemester: 2 },
      update: { stageId: second.id, acquisitionSemester: 2 },
    });
    assert.deepEqual(await acquired(), new Set([stageId]));

    // Cancelled: neither acquired nor awaiting payment.
    await tx.order.update({
      where: { id: order.id },
      data: { cancelledAt: NOW, cancelledReason: "Compra cancelada" },
    });
    const cancelled = await read();
    assert.equal(cancelled.has(values.studentId), false);
  });
});

void it("keeps a manual split and a manual card fee per receivable", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const service = finance(tx, ADMIN.id);
    const price = (await service.readMaterialPrice())!.adult;
    const book = (
      schedule: {
        method: string;
        externalInstallments: number;
        amountCents?: number;
        cardFeePct?: number;
      }[],
    ): Parameters<typeof service.createMonthlyContract>[0] => ({
      ...values,
      commandId: randomUUID(),
      durationMonths: 12,
      books: [
        {
          stageId,
          acquisitionSemester: null,
          acquisition: {
            stageIds: [stageId],
            category: "ADULT" as const,
            payment: "CASH" as const,
            installmentCount: 1,
            quoteVersion: price.version,
            expectedTotalCents: price.cashCents,
            priceOverrideCents: 60000,
            firstDueDate: "2026-01-31",
            schedule,
          },
        },
      ],
    });
    await assert.rejects(
      service.createMonthlyContract(
        book([
          { method: "PIX", externalInstallments: 1, amountCents: 20000 },
          { method: "PIX", externalInstallments: 1, amountCents: 30000 },
        ]),
      ),
      /soma das parcelas/,
    );
    const contract = await service.createMonthlyContract(
      book([
        { method: "CREDIT", externalInstallments: 2, amountCents: 20000, cardFeePct: 4.5 },
        { method: "PIX", externalInstallments: 1, amountCents: 40000 },
      ]),
    );
    const lines = await tx.installment.findMany({
      where: { order: { contractId: contract.id, kind: "MATERIAL" } },
      orderBy: { sequenceNumber: "asc" },
    });
    assert.deepEqual(
      lines.map((line) => [line.amountCents, line.plannedMethod, Number(line.plannedCardFeePct)]),
      [
        [20000, "CREDIT", 4.5],
        [40000, "PIX", 0],
      ],
    );
    assert.equal(lines[0]!.plannedCardFeeCents, 942);
    assert.equal(await tx.paymentEntry.count({ where: { payerId: values.payerId } }), 0);
  });
});

void it("plans book receivables without a payment method at nominal value", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const service = finance(tx, ADMIN.id);
    const price = (await service.readMaterialPrice())!.adult;
    const contract = await service.createMonthlyContract({
      ...values,
      commandId: randomUUID(),
      durationMonths: 12,
      books: [
        {
          stageId,
          acquisitionSemester: null,
          acquisition: {
            stageIds: [stageId],
            category: "ADULT" as const,
            payment: "CASH" as const,
            installmentCount: 1,
            quoteVersion: price.version,
            expectedTotalCents: price.cashCents,
            priceOverrideCents: 60000,
            firstDueDate: "2026-01-31",
            schedule: [
              { externalInstallments: 1, amountCents: 20000 },
              { method: "PIX", externalInstallments: 1, amountCents: 40000, cardFeePct: 0 },
            ],
          },
        },
      ],
    });
    const lines = await tx.installment.findMany({
      where: { order: { contractId: contract.id, kind: "MATERIAL" } },
      orderBy: { sequenceNumber: "asc" },
    });
    assert.deepEqual(
      lines.map((line) => [
        line.amountCents,
        line.plannedMethod,
        line.plannedExternalInstallments,
        line.plannedCardFeeCents,
      ]),
      [
        [20000, null, 1, 0],
        [40000, "PIX", 1, 0],
      ],
    );
    const sale = await tx.materialOrder.findFirstOrThrow({
      where: { order: { contractId: contract.id } },
    });
    assert.equal(sale.chargedAmountCents, 60000);
    assert.equal(sale.cardFeeCents, 0);
    const [first] = await service.previewPayments(
      { date: "2026-02-02", items: [{ installmentId: lines[0]!.id }] },
      NOW,
    );
    assert.equal(first?.line?.materialReceipt?.chargedCents, 20000);
    assert.equal(first?.line?.materialReceipt?.feeCents, 0);
    assert.equal(first?.line?.materialReceipt?.plannedMethod, undefined);
  });
});

void it("sells a book due outside the term at creation and later on a terminated contract", async () => {
  await scenario(async (tx, { stageId, values }) => {
    const service = finance(tx, ADMIN.id);
    const price = (await service.readMaterialPrice())!.adult;
    const book = (id: string, dueDate: string): AddContractMaterialInput["material"] => ({
      stageIds: [id],
      category: "ADULT",
      payment: "CASH",
      installmentCount: 1,
      quoteVersion: price.version,
      expectedTotalCents: price.cashCents,
      firstDueDate: dueDate,
      schedule: [{ externalInstallments: 1, dueDate }],
    });
    const contract = await service.createMonthlyContract({
      ...values,
      books: [{ stageId, acquisitionSemester: null, acquisition: book(stageId, "2031-01-10") }],
    });
    const dueDates = async (): Promise<string[]> => {
      const lines = await tx.installment.findMany({
        where: { order: { contractId: contract.id, kind: "MATERIAL" } },
        orderBy: { dueDate: "asc" },
      });
      return lines.map((line) => line.dueDate.toISOString().slice(0, 10));
    };
    assert.deepEqual(await dueDates(), ["2031-01-10"]);
    const { version } = await service.previewTermination(contract.id, NOW);
    await service.confirmTermination(
      {
        contractId: contract.id,
        commandId: randomUUID(),
        version,
        reason: "Mudança de cidade",
        feePct: 0,
        retainedChargesCents: 0,
        dueDate: "2031-01-10",
        enrollmentIds: [],
        acknowledged: true,
      },
      NOW,
    );
    await service.addContractMaterial({
      commandId: randomUUID(),
      contractId: contract.id,
      firstDueDate: "2031-02-10",
      material: book(await nextStage(tx, stageId), "2031-02-10"),
    });
    assert.deepEqual(await dueDates(), ["2031-01-10", "2031-02-10"]);
  });
});
