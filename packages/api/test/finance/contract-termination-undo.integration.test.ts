import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db, type TransactionClient } from "@lazuli/db";
import type { ContractTerminationConfirm } from "@lazuli/validators";
import { finance } from "../../src/finance/index.js";
import { transferEnrollment } from "../../src/enrollment/transfer.js";
import { contractMaterialFixture } from "../support/contract-material-fixture.js";
import {
  payInstallment,
  rolledBack,
  siblingsFixture,
  type SchoolFixture,
} from "../support/termination-fixture.js";

// Tuitions fall on 10/01, 10/02, 10/03 and 10/04: two are overdue and two are ahead.
const NOW = new Date("2026-02-15T15:00:00Z");
const LATER = new Date("2026-02-20T15:00:00Z");
void after(() => db.$disconnect());

type Scene = { tx: TransactionClient; school: SchoolFixture };

async function terminate(
  { tx, school }: Scene,
  values: Partial<ContractTerminationConfirm> = {},
): Promise<void> {
  const service = finance(tx, school.actorId);
  const preview = await service.previewTermination(school.contractId, NOW);
  await service.confirmTermination(
    {
      contractId: school.contractId,
      commandId: randomUUID(),
      version: preview.version,
      feeCents: 0,
      retainedChargesCents: 0,
      dueDate: "2026-02-20",
      enrollmentIds: [school.enrollmentId],
      reason: "Rescindido no aluno errado",
      acknowledged: true,
      ...values,
    },
    NOW,
  );
}

async function outstanding({ tx, school }: Scene): Promise<number> {
  const summary = await finance(tx, school.actorId).studentSummary({
    studentId: school.studentId,
    now: LATER,
  });
  return summary.outstandingCents;
}

/** As if whoever undoes had just reviewed the ending the contract has now. */
async function undo({
  tx,
  school,
}: Scene): ReturnType<ReturnType<typeof finance>["undoTermination"]> {
  const { contractId } = school;
  const { terminationCommandId } = await tx.contract.findUniqueOrThrow({
    where: { id: contractId },
  });
  return finance(tx, school.actorId).undoTermination(
    { contractId, terminationId: terminationCommandId ?? randomUUID() },
    LATER,
  );
}

async function statusOf({ tx, school }: Scene): Promise<string> {
  const student = await tx.student.findUniqueOrThrow({ where: { id: school.studentId } });
  return student.status;
}

async function payTuition(
  { tx, school }: Scene,
  installment: number,
): Promise<{ paymentId: string; allocationId: string }> {
  return payInstallment(tx, {
    payerId: school.payerId,
    actorId: school.actorId,
    installmentId: school.installmentIds[installment]!,
    amountCents: 30_000,
    date: "2026-02-01",
  });
}

async function reverse(
  { tx, school }: Scene,
  values: {
    payment: { paymentId: string; allocationId: string };
    kind: "CANCELLATION" | "REFUND";
    amountCents: number;
    chargeAgain?: boolean;
  },
): Promise<{ chargedAgainCents: number; releasedCents: number } | null> {
  const options = await finance(tx, school.actorId).paymentReversalOptions(
    values.payment.paymentId,
  );
  const result = await finance(tx, school.actorId).reversePayment(
    {
      commandId: randomUUID(),
      paymentEntryId: values.payment.paymentId,
      kind: values.kind,
      seenAvailableCents: options.availableAmountCents,
      ...(values.chargeAgain !== undefined && { chargeAgain: values.chargeAgain }),
      ...(values.kind === "REFUND" && { refundMethod: "PIX", occurredOn: new Date("2026-02-18") }),
      allocations: [
        { paymentAllocationId: values.payment.allocationId, amountCents: values.amountCents },
      ],
    },
    LATER,
  );
  return result.endedContract;
}

void test("undoing a termination takes back only what it did", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    const scene = { tx, school };
    // Forgiven before, for another reason: it must stay forgiven.
    await tx.installment.update({
      where: { id: school.installmentIds[0]! },
      data: { waivedAt: new Date("2026-01-30T12:00:00Z"), waivedReason: "Cortesia" },
    });
    const before = await outstanding(scene);
    const scheduled = await tx.enrollmentAction.create({
      data: {
        enrollmentId: school.enrollmentId,
        kind: "EXIT",
        status: "SCHEDULED",
        effectiveDate: new Date("2026-03-30"),
        recordedById: school.actorId,
      },
    });
    await terminate(scene, { feeCents: 5000 });
    assert.equal(await outstanding(scene), 35_000);
    assert.equal(await statusOf(scene), "DROPPED");

    const review = await undo(scene);
    assert.deepEqual(review.reopened, { count: 3, cents: 90_000 });
    assert.equal(review.settlementCents, 35_000);
    assert.equal(await outstanding(scene), before);
    assert.equal(await statusOf(scene), "ACTIVE");
    const contract = await tx.contract.findUniqueOrThrow({ where: { id: school.contractId } });
    assert.equal(contract.terminatedAt, null);
    const courtesy = await tx.installment.findUniqueOrThrow({
      where: { id: school.installmentIds[0]! },
    });
    assert.equal(courtesy.waivedReason, "Cortesia");
    const enrollment = await tx.enrollment.findUniqueOrThrow({
      where: { id: school.enrollmentId },
      include: { progressRecords: true, actions: true },
    });
    assert.equal(enrollment.exitDate, null);
    assert.equal(enrollment.progressRecords[0]?.endDate, null);
    const statuses = new Map(
      enrollment.actions.map((row) => [row.id === scheduled.id, row.status]),
    );
    assert.equal(statuses.get(true), "SCHEDULED");
    assert.equal(statuses.get(false), "CANCELLED");
    await assert.rejects(undo(scene), /não está encerrado/);
    await terminate(scene);
  });
});

void test("a first class cancelled with the termination comes back scheduled", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    const scene = { tx, school };
    const start = new Date("2026-03-02");
    await tx.pedagogicalProgress.updateMany({
      where: { enrollmentId: school.enrollmentId },
      data: { startDate: start },
    });
    await tx.enrollment.update({
      where: { id: school.enrollmentId },
      data: { entryDate: start },
    });
    await tx.enrollmentAction.create({
      data: {
        enrollmentId: school.enrollmentId,
        kind: "ENTRY",
        status: "SCHEDULED",
        effectiveDate: start,
        recordedById: school.actorId,
      },
    });
    await terminate(scene, { enrollmentIds: [] });
    assert.equal(await tx.enrollment.count({ where: { studentId: school.studentId } }), 0);
    await undo(scene);
    const enrollment = await tx.enrollment.findUniqueOrThrow({
      where: { id: school.enrollmentId },
      include: { actions: true, progressRecords: { where: { deletedAt: null } } },
    });
    assert.equal(enrollment.actions[0]?.status, "SCHEDULED");
    assert.equal(enrollment.progressRecords.length, 1);
  });
});

void test("a paid settlement or a later contract is refused, saying what to do", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    const scene = { tx, school };
    await terminate(scene, { feeCents: 5000 });
    const settlement = await tx.installment.findFirstOrThrow({
      where: { order: { kind: "OTHER", beneficiaries: { some: { studentId: school.studentId } } } },
    });
    const payment = await payInstallment(tx, {
      payerId: school.payerId,
      actorId: school.actorId,
      installmentId: settlement.id,
      amountCents: 5000,
      date: "2026-02-16",
    });
    await assert.rejects(undo(scene), /Cancele esse recebimento/);
    await tx.paymentAllocation.update({
      where: { id: payment.allocationId },
      data: { deletedAt: LATER },
    });
    await finance(tx, school.actorId).createMonthlyContract({
      commandId: randomUUID(),
      studentId: school.studentId,
      payerId: school.payerId,
      agreedOn: "2026-02-16",
      startsOn: "2026-05-01",
      durationMonths: 4,
      firstDueDate: "2026-05-10",
      monthlyAmountCents: 30_000,
      material: await contractMaterialFixture(tx, `Fixture ${randomUUID().slice(0, 8)} `),
    });
    const { blockers } = await finance(tx, school.actorId).reviewTerminationUndo(
      school.contractId,
      LATER,
    );
    assert.equal(blockers.length, 1);
    assert.match(blockers[0]!, /Rescinda o contrato novo/);
  });
});

void test("money returned after the termination does not recreate the debt", async () => {
  for (const { kind, amountCents } of [
    { kind: "CANCELLATION", amountCents: 30_000 },
    { kind: "REFUND", amountCents: 30_000 },
    { kind: "REFUND", amountCents: 10_000 },
  ] as const)
    await rolledBack(async (tx) => {
      const school = await siblingsFixture(tx);
      const scene = { tx, school };
      const payment = await payTuition(scene, 3);
      await terminate(scene, { waivedInstallmentIds: school.installmentIds.slice(0, 2) });
      assert.deepEqual(await reverse(scene, { payment, kind, amountCents }), {
        chargedAgainCents: 0,
        releasedCents: amountCents,
      });
      assert.equal(await outstanding(scene), 0);
      // The contract is in force again, and so is the tuition whose money went back.
      await undo(scene);
      assert.equal(await outstanding(scene), 90_000 + amountCents);
    });
});

void test("a month already due whose payment never happened is still owed; a refund forgives it", async () => {
  for (const { kind, owed } of [
    { kind: "CANCELLATION", owed: 30_000 },
    { kind: "REFUND", owed: 0 },
  ] as const)
    await rolledBack(async (tx) => {
      const school = await siblingsFixture(tx);
      const scene = { tx, school };
      const payment = await payTuition(scene, 0);
      await terminate(scene, { waivedInstallmentIds: [school.installmentIds[1]!] });
      await reverse(scene, { payment, kind, amountCents: 30_000 });
      assert.equal(await outstanding(scene), owed);
    });
});

type Step = { kind: "CANCELLATION" | "REFUND"; amountCents: number; chargeAgain?: boolean };
/** One tuition of R$ 300 due before the end, paid in full or in part, then taken back in steps. */
const COMBINATIONS: { paidCents: number; steps: Step[]; owedCents: number }[] = [
  { paidCents: 30_000, steps: [refund(10_000), cancel(20_000)], owedCents: 20_000 },
  { paidCents: 30_000, steps: [cancel(20_000), refund(10_000)], owedCents: 20_000 },
  { paidCents: 30_000, steps: [cancel(10_000), cancel(20_000)], owedCents: 30_000 },
  { paidCents: 30_000, steps: [refund(10_000), refund(20_000)], owedCents: 0 },
  { paidCents: 30_000, steps: [cancel(20_000, false), cancel(10_000)], owedCents: 10_000 },
  { paidCents: 30_000, steps: [cancel(10_000), cancel(20_000, false)], owedCents: 10_000 },
  // The R$ 200 left open were settled by the termination and stay out of it.
  { paidCents: 10_000, steps: [cancel(10_000)], owedCents: 10_000 },
  { paidCents: 10_000, steps: [refund(4000), cancel(6000)], owedCents: 6000 },
];
function refund(amountCents: number): Step {
  return { kind: "REFUND", amountCents };
}
function cancel(amountCents: number, chargeAgain?: boolean): Step {
  return {
    kind: "CANCELLATION",
    amountCents,
    ...(chargeAgain !== undefined && { chargeAgain }),
  };
}

void test("returned money forgives its part and a receipt that never happened is owed, in any order", async () => {
  for (const { paidCents, steps, owedCents } of COMBINATIONS)
    await rolledBack(async (tx) => {
      const school = await siblingsFixture(tx);
      const scene = { tx, school };
      const before = await outstanding(scene);
      const payment = await payInstallment(tx, {
        payerId: school.payerId,
        actorId: school.actorId,
        installmentId: school.installmentIds[0]!,
        amountCents: paidCents,
        date: "2026-02-01",
      });
      await terminate(scene, {
        waivedInstallmentIds: school.installmentIds.slice(paidCents === 30_000 ? 1 : 0, 2),
      });
      assert.equal(await outstanding(scene), 0);
      for (const step of steps) await reverse(scene, { payment, ...step });
      assert.equal(await outstanding(scene), owedCents, JSON.stringify(steps));

      const { reopened } = await undo(scene);
      assert.equal(await outstanding(scene), before, JSON.stringify(steps));
      assert.equal(reopened.cents, before - owedCents);
    });
});

void test("the preview tells what is charged again before confirming", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    const scene = { tx, school };
    const service = finance(tx, school.actorId);
    const due = await payTuition(scene, 0);
    const ahead = await payTuition(scene, 3);
    const line = async ({
      paymentId,
    }: {
      paymentId: string;
    }): Promise<{ chargedAgainCents: Record<string, number>; mayForgive: boolean }> => {
      const { allocations } = await service.paymentReversalOptions(paymentId);
      const { chargedAgainCents, mayForgive } = allocations[0]!;
      return { chargedAgainCents, mayForgive };
    };
    assert.deepEqual(await line(due), {
      chargedAgainCents: { CANCELLATION: 30_000, REFUND: 30_000 },
      mayForgive: false,
    });
    await assert.rejects(
      reverse(scene, { payment: due, ...cancel(30_000, false) }),
      /contrato encerrado/,
    );
    await terminate(scene, { waivedInstallmentIds: [school.installmentIds[1]!] });
    assert.deepEqual(await line(due), {
      chargedAgainCents: { CANCELLATION: 30_000, REFUND: 0 },
      mayForgive: true,
    });
    assert.deepEqual(await line(ahead), {
      chargedAgainCents: { CANCELLATION: 0, REFUND: 0 },
      mayForgive: false,
    });
  });
});

void test("undoing gives back the exit of a transfer already recorded for later", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    const scene = { tx, school };
    const { stageId } = await tx.pedagogicalProgress.findFirstOrThrow({
      where: { enrollmentId: school.enrollmentId },
    });
    const target = await tx.class.create({
      data: {
        capacity: 8,
        format: "IN_PERSON",
        internalCode: `Fixture ${randomUUID()}`,
        portalClassName: "Fixture Destino",
        scheduleType: "PERSONALIZED",
        semesterId: school.periodId,
        teacherId: school.actorId,
        year: 2026,
      },
    });
    await transferEnrollment({
      database: tx,
      values: {
        enrollmentId: school.enrollmentId,
        targetClassId: target.id,
        entryDate: new Date("2026-03-01"),
      },
    });
    const records = (): Promise<object[]> =>
      tx.enrollment.findMany({
        where: { studentId: school.studentId },
        orderBy: { entryDate: "asc" },
        select: {
          id: true,
          entryDate: true,
          exitDate: true,
          exitReason: true,
          progressRecords: { select: { id: true, stageId: true, endDate: true, endReason: true } },
        },
      });
    const before = await records();
    assert.match(JSON.stringify(before), new RegExp(`2026-03-01.*TRANSFERRED.*${stageId}`));
    await terminate(scene);
    assert.notDeepEqual(await records(), before);
    await undo(scene);
    assert.deepEqual(await records(), before);
  });
});

void test("undoing only the first of two terminations puts the student in class as active", async () => {
  for (const kind of ["WITHDRAWAL", "PAUSE"] as const)
    await rolledBack(async (tx) => {
      const school = await siblingsFixture(tx);
      const scene = { tx, school };
      const { id: secondId } = await tx.contract.create({
        data: {
          studentId: school.studentId,
          payerId: school.payerId,
          startsOn: new Date("2026-01-01"),
          endsOn: new Date("2026-12-31"),
        },
      });
      const second = { tx, school: { ...school, contractId: secondId } };
      await terminate(scene, { kind });
      assert.equal(await statusOf(scene), "ACTIVE");
      await terminate(second, { kind, enrollmentIds: [] });
      assert.equal(await statusOf(scene), kind === "PAUSE" ? "SUSPENDED" : "DROPPED");

      const service = finance(tx, school.actorId);
      const announced = await service.reviewTerminationUndo(school.contractId, LATER);
      assert.equal(announced.studentStatus, "ACTIVE");
      await undo(scene);
      assert.equal(await statusOf(scene), "ACTIVE");
      const enrollment = await tx.enrollment.findUniqueOrThrow({
        where: { id: school.enrollmentId },
      });
      assert.equal(enrollment.exitDate, null);

      const afterwards = await undo(second);
      assert.equal(afterwards.studentStatus, null);
      assert.equal(await statusOf(scene), "ACTIVE");
    });
});

void test("after a conflict, the review and the student's summary are already up to date", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    const scene = { tx, school };
    const service = finance(tx, school.actorId);
    const stale = await service.previewTermination(school.contractId, NOW);
    const before = await outstanding(scene);
    // Another person receives an installment while this one reviews.
    await payTuition(scene, 0);
    await assert.rejects(
      terminate(scene, { version: stale.version }),
      /Atualize a prévia antes de confirmar/u,
    );
    const fresh = await service.previewTermination(school.contractId, NOW);
    assert.notEqual(fresh.version, stale.version);
    assert.equal(await outstanding(scene), before - 30_000);
    await terminate(scene, { version: fresh.version });
  });
});

void test("an undo reviewed for one termination never takes back a later one", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    const scene = { tx, school };
    const { contractId } = school;
    const service = finance(tx, school.actorId);
    await terminate(scene, { feeCents: 5_000 });
    const reviewed = await service.reviewTerminationUndo(contractId, LATER);
    // In another session the first one is undone and the contract ends again, on purpose.
    await undo(scene);
    await terminate(scene, { feeCents: 7_000, reason: "Agora a saída é de verdade" });
    const books = async (): Promise<object> => ({
      contract: await tx.contract.findUniqueOrThrow({ where: { id: contractId } }),
      orders: await tx.order.findMany({
        where: { OR: [{ contractId }, { payerId: school.payerId }] },
        include: { installments: { where: { deletedAt: {} }, orderBy: { id: "asc" } } },
        orderBy: { id: "asc" },
      }),
      enrollment: await tx.enrollment.findUniqueOrThrow({ where: { id: school.enrollmentId } }),
      status: await statusOf(scene),
    });
    const before = await books();
    await assert.rejects(
      service.undoTermination({ contractId, terminationId: reviewed.terminationId }, LATER),
      /já foi desfeito e o contrato foi encerrado de novo/u,
    );
    assert.deepEqual(await books(), before);
    // Reviewed again, the one that stands is the one undone.
    const { terminationId } = await service.reviewTerminationUndo(contractId, LATER);
    const undone = await service.undoTermination({ contractId, terminationId }, LATER);
    assert.equal(undone.settlementCents, reviewed.settlementCents + 2_000);
  });
});
