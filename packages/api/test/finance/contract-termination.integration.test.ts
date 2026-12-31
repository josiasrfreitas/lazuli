import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db, type Prisma, type TransactionClient } from "@lazuli/db";
import type { ContractTerminationConfirm } from "@lazuli/validators";
import { finance } from "../../src/finance/index.js";
import { contractMaterialFixture } from "../support/contract-material-fixture.js";
import {
  markAttendance,
  payInstallment,
  rolledBack,
  siblingsFixture,
  type SchoolFixture,
} from "../support/termination-fixture.js";

// Tuitions fall on 10/01, 10/02, 10/03 and 10/04: two are overdue and two are ahead.
const NOW = new Date("2026-02-15T15:00:00Z");
void after(() => db.$disconnect());

type Scene = { tx: TransactionClient; school: SchoolFixture };

async function terminate(
  { tx, school }: Scene,
  values: Partial<ContractTerminationConfirm>,
): Promise<ContractTerminationConfirm> {
  const service = finance(tx, school.actorId);
  const preview = await service.previewTermination(school.contractId, NOW);
  const input: ContractTerminationConfirm = {
    contractId: school.contractId,
    commandId: randomUUID(),
    version: preview.version,
    feePct: 0,
    retainedChargesCents: 0,
    dueDate: "2026-02-20",
    enrollmentIds: [school.enrollmentId],
    reason: "Assistiu a duas aulas e desistiu",
    acknowledged: true,
    ...values,
  };
  await service.confirmTermination(input, NOW);
  return input;
}

async function contractState({ tx, school }: Scene): Promise<{
  contract: Prisma.ContractGetPayload<Record<string, never>>;
  installments: Prisma.InstallmentGetPayload<Record<string, never>>[];
  settlements: Prisma.OrderGetPayload<{ include: { installments: true } }>[];
}> {
  const contract = await tx.contract.findUniqueOrThrow({ where: { id: school.contractId } });
  const installments = await tx.installment.findMany({
    where: { id: { in: school.installmentIds } },
    orderBy: { sequenceNumber: "asc" },
  });
  const settlements = await tx.order.findMany({
    where: { kind: "OTHER", beneficiaries: { some: { studentId: school.studentId } } },
    include: { installments: true },
  });
  return { contract, installments, settlements };
}

void test("a withdrawal without penalty cancels overdue and future tuition and creates no charge", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    const input = await terminate(
      { tx, school },
      {
        waivedInstallmentIds: school.installmentIds.slice(0, 2),
      },
    );
    const { contract, installments, settlements } = await contractState({ tx, school });
    assert.deepEqual(settlements, []);
    assert.equal(installments.filter((row) => row.waivedAt !== null).length, 4);
    assert.ok(installments.every((row) => row.waivedReason?.includes("duas aulas")));
    const snapshot = contract.terminationSnapshot as Record<string, object | number | string>;
    assert.equal(snapshot.totalCents, 0);
    assert.equal(snapshot.waivedOverduePrincipalCents, 60_000);
    assert.equal(snapshot.actorId, school.actorId);
    assert.deepEqual(snapshot.waivedInstallmentIds, input.waivedInstallmentIds);
    const summary = await finance(tx, school.actorId).studentSummary({
      studentId: school.studentId,
      now: NOW,
    });
    assert.equal(summary.outstandingCents, 0);
    const enrollment = await tx.enrollment.findUniqueOrThrow({
      where: { id: school.enrollmentId },
    });
    assert.equal(enrollment.exitReason, "DROPPED");
    const student = await tx.student.findUniqueOrThrow({ where: { id: school.studentId } });
    assert.equal(student.status, "DROPPED");
  });
});

void test("the settlement is found from the contract, and replaced tuition is told from forgiven", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    await terminate({ tx, school }, { waivedInstallmentIds: [school.installmentIds[0]!] });
    const listed = await finance(tx, school.actorId).installments(
      { view: "all", page: 1, pageSize: 25, contractId: school.contractId },
      NOW,
    );
    assert.ok("rows" in listed);
    const roles = new Map(listed.rows.map((row) => [row.installmentId, row.terminationRole]));
    // Forgiven, replaced by the settlement, and the two that were never due.
    assert.deepEqual(
      school.installmentIds.map((id) => roles.get(id)),
      [undefined, "REPLACED", undefined, undefined],
    );
    const settlements = listed.rows.filter((row) => row.terminationRole === "SETTLEMENT");
    assert.deepEqual(
      settlements.map((row) => [row.origin, row.collectibleBalanceCents]),
      [["OTHER", 30_000]],
    );
    const sibling = await finance(tx, school.actorId).installments(
      { view: "all", page: 1, pageSize: 25, contractId: school.siblingContractId },
      NOW,
    );
    assert.ok("rows" in sibling && sibling.rows.every((row) => !row.terminationRole));
  });
});

void test("the student keeps the status while another contract is in force", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    await finance(tx, school.actorId).createMonthlyContract({
      commandId: randomUUID(),
      studentId: school.studentId,
      payerId: school.payerId,
      agreedOn: "2026-02-01",
      startsOn: "2026-05-02",
      durationMonths: 4,
      firstDueDate: "2026-05-10",
      monthlyAmountCents: 30_000,
      material: await contractMaterialFixture(tx, `Fixture ${randomUUID().slice(0, 8)} `),
    });
    await terminate({ tx, school }, { waivedInstallmentIds: school.installmentIds.slice(0, 2) });
    const student = await tx.student.findUniqueOrThrow({ where: { id: school.studentId } });
    assert.equal(student.status, "ACTIVE");
  });
});

void test("a mixed selection charges only the overdue tuition that was kept, plus the fee", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    await terminate(
      { tx, school },
      {
        feePct: 10,
        waivedInstallmentIds: [school.installmentIds[0]!],
      },
    );
    const { settlements } = await contractState({ tx, school });
    // 300,00 kept from February and 10% of the 1.200,00 still unpaid.
    assert.deepEqual(
      settlements.map((order) => order.installments.map((row) => row.amountCents)),
      [[42_000]],
    );
  });
});

void test("omitting the selection keeps charging every overdue tuition", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    await terminate({ tx, school }, {});
    const { settlements } = await contractState({ tx, school });
    assert.equal(settlements[0]?.principalAmountCents, 60_000);
  });
});

void test("only overdue tuition of the contract can be chosen", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    for (const id of [school.installmentIds[3]!, randomUUID()])
      await assert.rejects(
        terminate({ tx, school }, { waivedInstallmentIds: [id] }),
        /parcelas vencidas deste contrato/,
      );
  });
});

void test("a payment after the chosen end stays on record, and only a date before the contract is refused", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    const payment = { payerId: school.payerId, actorId: school.actorId };
    await payInstallment(tx, {
      ...payment,
      installmentId: school.installmentIds[0]!,
      amountCents: 30_000,
      date: "2026-01-20",
    });
    await assert.rejects(
      terminate({ tx, school }, { effectiveDate: "2025-12-31" }),
      /a partir de 01\/01\/2026/,
    );
    await terminate({ tx, school }, { effectiveDate: "2026-01-15" });
    const { installments, settlements } = await contractState({ tx, school });
    assert.equal(installments[0]!.waivedAt, null);
    assert.deepEqual(settlements, []);
    const summary = await finance(tx, school.actorId).studentSummary({
      studentId: school.studentId,
      now: NOW,
    });
    assert.equal(summary.receivedCents, 30_000);
    assert.equal(summary.outstandingCents, 0);
  });
});

void test("a pause in the past closes the enrollment as paused and releases what fell due later", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    await markAttendance(tx, { ...school, date: "2026-01-14", status: "PRESENT" });
    await markAttendance(tx, { ...school, date: "2026-01-21", status: "ABSENT" });
    await terminate(
      { tx, school },
      {
        kind: "PAUSE",
        effectiveDate: "2026-01-20",
        waivedInstallmentIds: [school.installmentIds[0]!],
      },
    );
    const { contract, installments, settlements } = await contractState({ tx, school });
    assert.deepEqual(settlements, []);
    assert.equal(contract.terminatedAt?.toISOString(), "2026-01-20T15:00:00.000Z");
    // The decision was taken today, whatever date it takes effect.
    assert.ok(installments.every((row) => row.waivedAt?.getTime() === NOW.getTime()));
    const enrollment = await tx.enrollment.findUniqueOrThrow({
      where: { id: school.enrollmentId },
      include: { actions: true, progressRecords: true },
    });
    assert.equal(enrollment.exitDate?.toISOString().slice(0, 10), "2026-01-20");
    assert.equal(enrollment.exitReason, "SUSPENDED");
    assert.equal(enrollment.progressRecords[0]?.endReason, "SUSPENDED");
    assert.deepEqual(
      enrollment.actions.map(({ kind, status }) => [kind, status]),
      [["PAUSE", "APPLIED"]],
    );
    const { latestTermination } = await finance(tx, school.actorId).studentSummary({
      studentId: school.studentId,
      now: NOW,
    });
    assert.deepEqual(latestTermination, {
      contractId: school.contractId,
      date: "2026-01-20",
      kind: "PAUSE",
      hasSettlement: false,
    });
    const student = await tx.student.findUniqueOrThrow({ where: { id: school.studentId } });
    assert.equal(student.status, "SUSPENDED");
  });
});

void test("a future effective date is refused", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    await assert.rejects(
      terminate({ tx, school }, { effectiveDate: "2026-02-16" }),
      /não pode ser futura/,
    );
  });
});

void test("the class attended after the end stays inside the enrollment", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    await markAttendance(tx, { ...school, date: "2026-02-05", status: "PRESENT" });
    await terminate({ tx, school }, { effectiveDate: "2026-01-20" });
    const { contract } = await contractState({ tx, school });
    assert.equal(contract.terminatedAt?.toISOString().slice(0, 10), "2026-01-20");
    const enrollment = await tx.enrollment.findUniqueOrThrow({
      where: { id: school.enrollmentId },
    });
    assert.equal(enrollment.exitDate?.toISOString().slice(0, 10), "2026-02-06");
  });
});

void test("a duplicate contract can end while the student stays in the class", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    await terminate({ tx, school }, { enrollmentIds: [] });
    const enrollment = await tx.enrollment.findUniqueOrThrow({
      where: { id: school.enrollmentId },
    });
    assert.equal(enrollment.exitDate, null);
    const student = await tx.student.findUniqueOrThrow({ where: { id: school.studentId } });
    assert.equal(student.status, "ACTIVE");
  });
});

void test("a departure already scheduled is replaced by the termination", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    const scheduled = await tx.enrollmentAction.create({
      data: {
        enrollmentId: school.enrollmentId,
        kind: "EXIT",
        status: "SCHEDULED",
        effectiveDate: new Date("2026-03-30"),
        recordedById: school.actorId,
      },
    });
    await terminate({ tx, school }, {});
    const enrollment = await tx.enrollment.findUniqueOrThrow({
      where: { id: school.enrollmentId },
      include: { actions: { orderBy: { effectiveDate: "asc" } } },
    });
    assert.equal(enrollment.exitDate?.toISOString().slice(0, 10), "2026-02-15");
    assert.deepEqual(
      enrollment.actions.map((row) => [row.id === scheduled.id, row.status]),
      [
        [false, "APPLIED"],
        [true, "CANCELLED"],
      ],
    );
  });
});

void test("the fee is agreed in money and the charges may exceed the calculated ones", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    await terminate(
      { tx, school },
      {
        feeCents: 12_345,
        retainedChargesCents: 700,
        waivedInstallmentIds: school.installmentIds.slice(0, 2),
      },
    );
    const { contract, settlements } = await contractState({ tx, school });
    assert.equal(settlements[0]?.principalAmountCents, 13_045);
    const snapshot = contract.terminationSnapshot as Record<string, number>;
    assert.equal(snapshot.feePct, 10.29);
  });
});
