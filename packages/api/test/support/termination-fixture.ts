import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db, type TransactionClient } from "@lazuli/db";
import { finance } from "../../src/finance/index.js";
import { contractMaterialFixture, TEST_MATERIAL_SETTINGS } from "./contract-material-fixture.js";

export type SchoolFixture = {
  actorId: string;
  studentId: string;
  siblingId: string;
  payerId: string;
  contractId: string;
  siblingContractId: string;
  classId: string;
  periodId: string;
  enrollmentId: string;
  siblingEnrollmentId: string;
  installmentIds: string[];
  names: { student: string; sibling: string };
};

/** Two siblings under one payer, in one class, each with four tuitions due on the 10th. */
export async function siblingsFixture(tx: TransactionClient): Promise<SchoolFixture> {
  const tag = randomUUID().slice(0, 8);
  const names = { student: `Fixture ${tag} Engano`, sibling: `Fixture ${tag} Irmao` };
  const actorId = randomUUID();
  await tx.user.create({
    data: {
      id: actorId,
      email: `${actorId}@example.test`,
      name: "Fixture",
      role: "ADMIN",
      isEnabled: true,
    },
  });
  const settings = {
    tuitionCeilingCents: 30_000,
    maximumDiscountPct: 20,
    punctualityDiscountPct: 0,
    interestRatePctMonthly: 0,
    cancellationFeePct: 20,
    materialPriceCents: 0,
    ...TEST_MATERIAL_SETTINGS,
  };
  await tx.financeSettings.upsert({
    where: { id: "singleton" },
    create: { id: "singleton", ...settings },
    update: settings,
  });
  const payer = await tx.payer.create({ data: { name: `Fixture ${tag} Pagador` } });
  const material = await contractMaterialFixture(tx, `Fixture ${tag} `);
  const stageId = material.stageIds[0]!;
  const period = await tx.period.create({
    data: {
      name: `Fixture ${tag}`,
      startDate: new Date("2026-01-01"),
      endDate: new Date("2026-06-30"),
    },
  });
  const schoolClass = await tx.class.create({
    data: {
      capacity: 8,
      format: "IN_PERSON",
      internalCode: `Fixture ${tag}`,
      portalClassName: `Fixture ${tag} Turma`,
      scheduleType: "PERSONALIZED",
      semesterId: period.id,
      teacherId: actorId,
      year: 2026,
    },
  });
  const enroll = async (
    fullName: string,
  ): Promise<{ studentId: string; contractId: string; enrollmentId: string }> => {
    const student = await tx.student.create({ data: { fullName, status: "ACTIVE" } });
    const contract = await finance(tx, actorId).createMonthlyContract({
      commandId: randomUUID(),
      studentId: student.id,
      payerId: payer.id,
      agreedOn: "2026-01-01",
      startsOn: "2026-01-01",
      durationMonths: 4,
      firstDueDate: "2026-01-10",
      monthlyAmountCents: 30_000,
      material,
    });
    const enrollment = await tx.enrollment.create({
      data: {
        studentId: student.id,
        classId: schoolClass.id,
        entryDate: new Date("2026-01-05"),
        progressRecords: { create: { stageId, startDate: new Date("2026-01-05") } },
      },
    });
    return { studentId: student.id, contractId: contract.id, enrollmentId: enrollment.id };
  };
  const target = await enroll(names.student);
  const sibling = await enroll(names.sibling);
  const installments = await tx.installment.findMany({
    where: { order: { contractId: target.contractId, kind: "TUITION" } },
    orderBy: { sequenceNumber: "asc" },
    select: { id: true },
  });
  return {
    actorId,
    ...target,
    siblingId: sibling.studentId,
    siblingContractId: sibling.contractId,
    siblingEnrollmentId: sibling.enrollmentId,
    payerId: payer.id,
    classId: schoolClass.id,
    periodId: period.id,
    installmentIds: installments.map(({ id }) => id),
    names,
  };
}

export async function payInstallment(
  tx: TransactionClient,
  values: {
    payerId: string;
    actorId: string;
    installmentId: string;
    amountCents: number;
    date: string;
  },
): Promise<{ paymentId: string; allocationId: string }> {
  const authored = { createdById: values.actorId, updatedById: values.actorId };
  const payment = await tx.paymentEntry.create({
    data: {
      payerId: values.payerId,
      date: new Date(values.date),
      amountCents: values.amountCents,
      method: "PIX",
      ...authored,
      allocations: {
        create: {
          installmentId: values.installmentId,
          amountCents: values.amountCents,
          ...authored,
        },
      },
    },
    include: { allocations: true },
  });
  return { paymentId: payment.id, allocationId: payment.allocations[0]!.id };
}

export async function markAttendance(
  tx: TransactionClient,
  values: { classId: string; enrollmentId: string; date: string; status: "PRESENT" | "ABSENT" },
): Promise<string> {
  const session = await tx.classSession.create({
    data: {
      classId: values.classId,
      date: new Date(values.date),
      startTime: new Date("1970-01-01T18:00:00Z"),
      endTime: new Date("1970-01-01T19:00:00Z"),
    },
  });
  const row = await tx.attendance.create({
    data: {
      classSessionId: session.id,
      enrollmentId: values.enrollmentId,
      status: values.status,
    },
  });
  return row.id;
}

/** Runs on the real schema, checks deferred constraints, and leaves nothing behind. */
export async function rolledBack(work: (tx: TransactionClient) => Promise<void>): Promise<void> {
  const sentinel = new Error("rollback fixture");
  await assert.rejects(
    db.$transaction(
      async (tx) => {
        await work(tx);
        await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
        throw sentinel;
      },
      { timeout: 60_000 },
    ),
    (error) => error === sentinel,
  );
}
