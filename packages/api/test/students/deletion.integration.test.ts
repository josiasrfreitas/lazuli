import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { createCaller, type Context, type StaffUser } from "@lazuli/api";
import { db, type TransactionClient } from "@lazuli/db";
import type { StudentDeletionPreview } from "../../src/students/deletion.js";
import {
  markAttendance,
  payInstallment,
  rolledBack,
  siblingsFixture,
  type SchoolFixture,
} from "../support/termination-fixture.js";

const NOW = new Date("2026-02-15T15:00:00Z");
const REASON = "Cadastro feito duas vezes por engano";
void after(() => db.$disconnect());

type Scene = { tx: TransactionClient; school: SchoolFixture };

/** The real router inside the rolled back transaction, so the gates and the log are exercised. */
function callerFor(
  { tx, school }: Scene,
  role: StaffUser["role"] = "ADMIN",
): ReturnType<typeof createCaller> {
  const nested = new Proxy(tx, {
    get: (target, key) =>
      key === "$transaction"
        ? (work: (database: TransactionClient) => Promise<object>) => work(tx)
        : (Reflect.get(target, key) as object),
  });
  return createCaller({
    db: nested as object as Context["db"],
    now: NOW,
    staffUser: {
      id: school.actorId,
      role,
      name: "Fixture",
      email: "fixture@example.test",
      isEnabled: true,
    },
  });
}

/** Every listing where staff would meet the student, by the name shown on screen. */
async function listings(
  { tx, school }: Scene,
  { sessionId, name, studentId }: { sessionId: string; name: string; studentId: string },
): Promise<Record<string, boolean>> {
  const api = callerFor({ tx, school });
  const page = { page: 1, pageSize: 25 } as const;
  const results = {
    recebiveis: await api.finance.installments({ view: "all", ...page, studentId }),
    recebiveisPorPagador: await api.finance.installments({ view: "all", ...page, search: name }),
    inadimplentes: await api.dashboard.overdueStudents(),
    alunos: await api.students.list({ ...page, search: name }),
    busca: await api.commandSearch.lookup({ query: name }),
    turma: await api.classes.roster({ id: school.classId, ...page }),
    chamada: await api.attendance.sessionRoster({ sessionId }),
    formacao: await api.semesterOrganization.students({
      semesterId: school.periodId,
      search: name,
      unassigned: false,
    }),
    periodo: await api.semesterOrganization.detail({ semesterId: school.periodId }),
  };
  return Object.fromEntries(
    Object.entries(results).map(([key, value]) => [key, JSON.stringify(value).includes(name)]),
  );
}

async function schoolWithRecords(
  tx: TransactionClient,
): Promise<{ school: SchoolFixture; sessionId: string; attendanceId: string }> {
  const school = await siblingsFixture(tx);
  const attendanceId = await markAttendance(tx, {
    classId: school.classId,
    enrollmentId: school.enrollmentId,
    date: "2026-01-12",
    status: "PRESENT",
  });
  const { classSessionId: sessionId } = await tx.attendance.findUniqueOrThrow({
    where: { id: attendanceId },
  });
  for (const studentId of [school.studentId, school.siblingId])
    await tx.semesterPlacement.create({
      data: {
        studentId,
        semesterId: school.periodId,
        mode: "ENTRY",
        recordedById: school.actorId,
      },
    });
  return { school, sessionId, attendanceId };
}

async function deleteReviewed({ tx, school }: Scene): Promise<StudentDeletionPreview> {
  const api = callerFor({ tx, school });
  const preview = await api.students.previewDeletion({ id: school.studentId });
  await api.students.delete({ id: school.studentId, version: preview.version, reason: REASON });
  return preview;
}

void test("deleting shows what is affected and removes the student, and only them, from every listing", async () => {
  await rolledBack(async (tx) => {
    const { school, sessionId } = await schoolWithRecords(tx);
    const student = { sessionId, name: school.names.student, studentId: school.studentId };
    const sibling = { sessionId, name: school.names.sibling, studentId: school.siblingId };
    const before = await listings({ tx, school }, student);
    assert.ok(Object.values(before).every(Boolean), JSON.stringify(before));
    const siblingBefore = await listings({ tx, school }, sibling);

    const preview = await deleteReviewed({ tx, school });
    assert.equal(preview.contracts, 1);
    assert.ok(preview.openCharges.cents >= 120_000);
    assert.deepEqual(preview.payments, { count: 0, cents: 0 });
    assert.equal(preview.payers.length, 1);
    assert.equal(preview.classes.length, 1);
    assert.equal(preview.attendance, 1);
    assert.equal(preview.placements, 1);

    const afterwards = await listings({ tx, school }, student);
    assert.ok(!Object.values(afterwards).some(Boolean), JSON.stringify(afterwards));
    assert.deepEqual(await listings({ tx, school }, sibling), siblingBefore);
    const payer = await tx.payer.findUniqueOrThrow({ where: { id: school.payerId } });
    assert.equal(payer.deletedAt, null);
  });
});

void test("a student with a payment is refused with the way out, and accepted once it is reversed", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    const { paymentId, allocationId } = await payInstallment(tx, {
      payerId: school.payerId,
      actorId: school.actorId,
      installmentId: school.installmentIds[0]!,
      amountCents: 30_000,
      date: "2026-01-10",
    });
    const api = callerFor({ tx, school });
    const preview = await api.students.previewDeletion({ id: school.studentId });
    assert.deepEqual(preview.payments, { count: 1, cents: 30_000 });
    await assert.rejects(
      api.students.delete({ id: school.studentId, version: preview.version, reason: REASON }),
      /Cancele ou estorne o recebimento no Financeiro/u,
    );
    const kept = await tx.student.findUniqueOrThrow({ where: { id: school.studentId } });
    assert.equal(kept.deletedAt, null);

    await api.finance.reversePayment({
      commandId: randomUUID(),
      paymentEntryId: paymentId,
      kind: "CANCELLATION",
      reason: "Lançado no aluno errado",
      seenAvailableCents: 30_000,
      allocations: [{ paymentAllocationId: allocationId, amountCents: 30_000 }],
    });
    await deleteReviewed({ tx, school });
    const payment = await tx.paymentEntry.findUniqueOrThrow({ where: { id: paymentId } });
    assert.equal(payment.deletedAt, null);
  });
});

void test("a change after the review asks for a new review", async () => {
  await rolledBack(async (tx) => {
    const { school } = await schoolWithRecords(tx);
    const api = callerFor({ tx, school });
    const { version } = await api.students.previewDeletion({ id: school.studentId });
    await markAttendance(tx, {
      classId: school.classId,
      enrollmentId: school.enrollmentId,
      date: "2026-01-19",
      status: "ABSENT",
    });
    await assert.rejects(
      api.students.delete({ id: school.studentId, version, reason: REASON }),
      /Confira de novo/u,
    );
  });
});

void test("restoring brings back exactly what the deletion removed, even in an archived class", async () => {
  await rolledBack(async (tx) => {
    const { school, sessionId, attendanceId } = await schoolWithRecords(tx);
    await tx.attendance.update({
      where: { id: attendanceId },
      data: { deletedAt: new Date("2026-01-20T12:00:00Z") },
    });
    const student = { sessionId, name: school.names.student, studentId: school.studentId };
    const before = await listings({ tx, school }, student);
    const reviewed = await deleteReviewed({ tx, school });
    await tx.class.update({ where: { id: school.classId }, data: { status: "ARCHIVED" } });

    const api = callerFor({ tx, school });
    await api.students.restore({ id: school.studentId });
    assert.deepEqual(await listings({ tx, school }, student), before);
    const restored = await api.students.previewDeletion({ id: school.studentId });
    assert.deepEqual({ ...restored, version: "" }, { ...reviewed, version: "" });
    const removedEarlier = await tx.attendance.findUnique({ where: { id: attendanceId } });
    assert.equal(removedEarlier, null);
    await assert.rejects(api.students.restore({ id: school.studentId }), /Não há cadastro/u);

    const events = await tx.activityEvent.findMany({
      where: {
        subjectId: school.studentId,
        action: { in: ["students.delete", "students.restore"] },
      },
      orderBy: { createdAt: "asc" },
    });
    assert.deepEqual(events.map(({ action }) => action).toSorted(), [
      "students.delete",
      "students.restore",
    ]);
    assert.ok(events.some(({ description }) => description?.includes(REASON)));
  });
});

void test("the activity log offers the way back while the student is still removed", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    const api = callerFor({ tx, school });
    const logged = async (): Promise<[string, boolean, boolean][]> => {
      const { rows } = await api.activity.list({ search: school.names.student, period: "ALL" });
      return rows
        .filter((row) => row.action.startsWith("students."))
        .map((row): [string, boolean, boolean] => [row.action, row.restorable, row.href !== null])
        .toSorted(([left], [right]) => left.localeCompare(right));
    };
    await deleteReviewed({ tx, school });
    assert.deepEqual(await logged(), [["students.delete", true, false]]);
    await api.students.restore({ id: school.studentId });
    assert.deepEqual(await logged(), [
      ["students.delete", false, true],
      ["students.restore", false, true],
    ]);
  });
});

void test("restoring into a class that filled up meanwhile works and says so", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    await deleteReviewed({ tx, school });
    await tx.class.update({ where: { id: school.classId }, data: { capacity: 1 } });
    const { overCapacity } = await callerFor({ tx, school }).students.restore({
      id: school.studentId,
    });
    assert.deepEqual(
      overCapacity.map(({ enrolled, capacity }) => ({ enrolled, capacity })),
      [{ enrolled: 2, capacity: 1 }],
    );
  });
});

void test("only administrators may delete or restore", async () => {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    const { version } = await callerFor({ tx, school }).students.previewDeletion({
      id: school.studentId,
    });
    for (const role of ["COORDINATOR", "SECRETARY", "TEACHER"] as const) {
      const api = callerFor({ tx, school }, role);
      const id = school.studentId;
      await assert.rejects(api.students.previewDeletion({ id }), { code: "FORBIDDEN" });
      await assert.rejects(api.students.delete({ id, version, reason: REASON }), {
        code: "FORBIDDEN",
      });
      await assert.rejects(api.students.restore({ id }), { code: "FORBIDDEN" });
    }
  });
});
