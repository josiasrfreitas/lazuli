import { createHash } from "node:crypto";
import type { TransactionClient } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";
import type { StudentDeletion } from "@lazuli/validators";
import { sql } from "kysely";
import { lockStudentEnrollment } from "../enrollment/data.js";
import { ledgerQuery } from "../finance/internal/installments-query.js";
import { remainingAllocationCents } from "../finance/internal/payment-net.js";
import { lockInstallments } from "../finance/internal/payment-store.js";
import { badRequest, notFound } from "../trpc/errors.js";
import { stampStudent, studentOrderIds } from "./deletion-cascade.js";
import { STUDENT_NOT_FOUND_MESSAGE } from "./errors.js";

export type StudentDeletionPreview = {
  studentId: string;
  studentName: string;
  contracts: number;
  openCharges: { count: number; cents: number };
  /** Receipts not fully reversed. While there is any, the student cannot be deleted. */
  payments: { count: number; cents: number };
  /** Kept as they are, with every other student they pay for. */
  payers: string[];
  classes: string[];
  attendance: number;
  /** Next-period placements and scheduled appointments. */
  placements: number;
  appointments: number;
  leads: number;
  notes: number;
  files: number;
  version: string;
};
type Input = { database: TransactionClient; now: Date };

export async function previewStudentDeletion({
  database,
  id,
  now,
}: Input & { id: string }): Promise<StudentDeletionPreview> {
  const student = await database.student.findFirst({
    where: { id, deletedAt: null },
    select: { fullName: true, updatedAt: true },
  });
  if (!student) throw notFound(STUDENT_NOT_FOUND_MESSAGE);
  const orderIds = await studentOrderIds(database, { studentId: id, deletedAt: null });
  const facts = {
    ...(await financeFacts(database, { studentId: id, orderIds, now })),
    ...(await academicFacts(database, id)),
    ...(await recordFacts(database, id)),
  };
  const version = createHash("sha256")
    .update(JSON.stringify([student.updatedAt, orderIds, facts]))
    .digest("hex");
  return { studentId: id, studentName: student.fullName, ...facts, version };
}

type FinanceFacts = Pick<
  StudentDeletionPreview,
  "contracts" | "openCharges" | "payments" | "payers"
>;
async function financeFacts(
  database: TransactionClient,
  { studentId, orderIds, now }: { studentId: string; orderIds: string[]; now: Date },
): Promise<FinanceFacts> {
  const contracts = await database.contract.findMany({
    where: { studentId, deletedAt: null },
    select: { payer: { select: { name: true } } },
  });
  const orders = await database.order.findMany({
    where: { id: { in: orderIds }, payerId: { not: null } },
    select: { payer: { select: { name: true } } },
  });
  const openCharges = await ledgerQuery({
    kysely: database.$kysely,
    businessDate: saoPauloDateOnly(now),
    search: undefined,
    studentId,
  })
    .selectFrom("ledger")
    .select([
      sql<number>`count(*)::int`.as("count"),
      sql<number>`coalesce(sum("collectibleBalanceCents"), 0)::float8`.as("cents"),
    ])
    .where("collectibleBalanceCents", ">", 0)
    .executeTakeFirstOrThrow();
  const names = [...contracts, ...orders].flatMap(({ payer }) => (payer ? [payer.name] : []));
  return {
    contracts: contracts.length,
    openCharges,
    payments: await activePayments(database, orderIds),
    payers: [...new Set(names)].toSorted((left, right) => left.localeCompare(right, "pt-BR")),
  };
}

async function activePayments(
  database: TransactionClient,
  orderIds: string[],
): Promise<{ count: number; cents: number }> {
  const allocations = await database.paymentAllocation.findMany({
    where: {
      deletedAt: null,
      paymentEntry: { deletedAt: null },
      installment: { orderId: { in: orderIds } },
    },
    select: {
      paymentEntryId: true,
      amountCents: true,
      reversals: {
        where: { deletedAt: null, reversal: { deletedAt: null } },
        select: { amountCents: true },
      },
    },
  });
  const active = allocations.filter((row) => remainingAllocationCents(row) > 0);
  return {
    count: new Set(active.map((row) => row.paymentEntryId)).size,
    cents: active.reduce((sum, row) => sum + remainingAllocationCents(row), 0),
  };
}

async function academicFacts(
  database: TransactionClient,
  studentId: string,
): Promise<Pick<StudentDeletionPreview, "classes" | "attendance" | "placements" | "appointments">> {
  const enrollments = await database.enrollment.findMany({
    where: { studentId, deletedAt: null },
    select: { class: { select: { portalClassName: true } } },
    orderBy: [{ entryDate: "desc" }, { id: "asc" }],
  });
  return {
    classes: enrollments.map((row) => row.class.portalClassName),
    attendance: await database.attendance.count({
      where: { deletedAt: null, enrollment: { studentId } },
    }),
    placements: await database.semesterPlacement.count({ where: { studentId, deletedAt: null } }),
    appointments: await database.pedagogicalAppointment.count({
      where: { studentId, deletedAt: null },
    }),
  };
}

async function recordFacts(
  database: TransactionClient,
  studentId: string,
): Promise<Pick<StudentDeletionPreview, "leads" | "notes" | "files">> {
  const documents = await database.studentDocumentFile.count({
    where: { deletedAt: null, session: { studentId, deletedAt: null } },
  });
  const attachments = await database.noteAttachment.count({
    where: { deletedAt: null, note: { studentId, deletedAt: null } },
  });
  const assessments = await database.assessmentFile.count({
    where: { deletedAt: null, removedAt: null, assessment: { studentId } },
  });
  return {
    leads: await database.admissionCandidate.count({
      where: { deletedAt: null, OR: [{ studentId }, { enrollment: { studentId } }] },
    }),
    notes: await database.note.count({ where: { studentId, deletedAt: null } }),
    files: documents + attachments + assessments,
  };
}

export async function deleteStudent({
  database,
  values,
  now,
}: Input & { values: StudentDeletion }): Promise<{ id: string; preview: StudentDeletionPreview }> {
  const studentId = values.id;
  await lockStudent(database, studentId);
  const orderIds = await studentOrderIds(database, { studentId, deletedAt: null });
  const installments = await database.installment.findMany({
    where: { orderId: { in: orderIds } },
    select: { id: true },
  });
  await lockInstallments(database, installments.map(({ id }) => id).toSorted());
  const preview = await previewStudentDeletion({ database, id: studentId, now });
  // Said before the version check: a payment received meanwhile is the reason that matters.
  if (preview.payments.count > 0)
    throw badRequest(
      "Este aluno tem pagamento registrado. Cancele ou estorne o recebimento no Financeiro do aluno antes de excluir o cadastro.",
    );
  if (preview.version !== values.version)
    throw badRequest("O cadastro mudou depois da conferência. Confira de novo antes de excluir.");
  await stampStudent(database, { studentId, from: null, to: now });
  return { id: studentId, preview };
}

export async function restoreStudent({
  database,
  id,
}: Pick<Input, "database"> & { id: string }): Promise<{ id: string; studentName: string }> {
  await lockStudent(database, id);
  const student = await database.student.findFirst({
    where: { id, deletedAt: { not: null } },
    select: { fullName: true, deletedAt: true },
  });
  if (!student?.deletedAt) throw notFound("Não há cadastro excluído para restaurar.");
  await assertVipSeatsFree(database, { studentId: id, deletedAt: student.deletedAt });
  await stampStudent(database, { studentId: id, from: student.deletedAt, to: null });
  return { id, studentName: student.fullName };
}

/** Another pupil may have taken the only seat of a VIP class while the student was deleted. */
async function assertVipSeatsFree(
  database: TransactionClient,
  { studentId, deletedAt }: { studentId: string; deletedAt: Date },
): Promise<void> {
  const enrollments = await database.enrollment.findMany({
    where: { studentId, deletedAt, class: { scheduleType: "VIP" } },
    select: {
      classId: true,
      entryDate: true,
      exitDate: true,
      class: { select: { portalClassName: true } },
    },
  });
  for (const { classId, entryDate, exitDate, class: schoolClass } of enrollments) {
    const occupied = await database.enrollment.count({
      where: {
        classId,
        deletedAt: null,
        ...(exitDate && { entryDate: { lt: exitDate } }),
        OR: [{ exitDate: null }, { exitDate: { gt: entryDate } }],
      },
    });
    if (occupied > 0)
      throw badRequest(
        `A turma VIP ${schoolClass.portalClassName} já foi ocupada por outro aluno neste período.`,
      );
  }
}

async function lockStudent(database: TransactionClient, id: string): Promise<void> {
  await lockStudentEnrollment(database, id);
  await database.$queryRaw`SELECT id FROM "Student" WHERE id = ${id}::uuid FOR UPDATE`;
  await database.$queryRaw`
    SELECT id FROM "Contract" WHERE student_id = ${id}::uuid ORDER BY id FOR UPDATE
  `;
}
