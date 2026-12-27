import { settleRegistrations } from "@lazuli/db/registrations";
import type { Prisma, TransactionClient } from "@lazuli/db";

type Stamp = { from: Date | null; to: Date | null };

/** Orders charged for this student: through the contract, or directly when there is none. */
export async function studentOrderIds(
  database: Pick<TransactionClient, "order">,
  { studentId, deletedAt }: { studentId: string; deletedAt: Date | null },
): Promise<string[]> {
  const orders = await database.order.findMany({
    where: {
      deletedAt,
      OR: [{ contract: { studentId } }, { beneficiaries: { some: { studentId, deletedAt } } }],
    },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  return orders.map(({ id }) => id);
}

/**
 * Moves the student and everything that exists only because of them between live and deleted.
 *
 * Every row of one deletion carries the student's own `deletedAt`, so restoring brings back exactly
 * that set and leaves alone what had been removed before. Payers, guardians, addresses, payments
 * and stored files are not part of the set.
 */
export async function stampStudent(
  database: TransactionClient,
  { studentId, ...stamp }: Stamp & { studentId: string },
): Promise<void> {
  const orderIds = await studentOrderIds(database, { studentId, deletedAt: stamp.from });
  const data = { deletedAt: stamp.to };
  await database.student.updateMany({ where: { id: studentId, deletedAt: stamp.from }, data });
  await stampFinance(database, { studentId, orderIds, stamp });
  await stampAcademic(database, { studentId, stamp });
  await stampFollowUp(database, { studentId, orderIds, stamp });
  // Raw, so that being deleted and restored does not pass for an edit by staff.
  await database.$executeRaw`
    UPDATE registrations SET deleted_at = ${stamp.to}
    WHERE student_id = ${studentId}::uuid AND deleted_at IS NOT DISTINCT FROM ${stamp.from}
  `;
  await settleRegistrations(database, [studentId]);
}

async function stampFinance(
  database: TransactionClient,
  { studentId, orderIds, stamp }: { studentId: string; orderIds: string[]; stamp: Stamp },
): Promise<void> {
  const deletedAt = stamp.from;
  const data = { deletedAt: stamp.to };
  const contract = { studentId };
  const orderId = { in: orderIds };
  await database.contract.updateMany({ where: { studentId, deletedAt }, data });
  await database.contractRenegotiation.updateMany({ where: { contract, deletedAt }, data });
  await database.contractRestructure.updateMany({ where: { contract, deletedAt }, data });
  await database.order.updateMany({ where: { id: orderId, deletedAt }, data });
  await database.orderBeneficiary.updateMany({ where: { orderId, studentId, deletedAt }, data });
  await database.installment.updateMany({ where: { orderId, deletedAt }, data });
  await database.installmentAdjustment.updateMany({
    where: { installment: { orderId }, deletedAt },
    data,
  });
}

/** Memberships precede their progress, which the database checks against them. */
async function stampAcademic(
  database: TransactionClient,
  { studentId, stamp }: { studentId: string; stamp: Stamp },
): Promise<void> {
  const deletedAt = stamp.from;
  const data = { deletedAt: stamp.to };
  const enrollment = { studentId };
  const owned = { where: { studentId, deletedAt }, data };
  const enrolled = { where: { enrollment, deletedAt }, data };
  await database.enrollment.updateMany(owned);
  await database.pedagogicalProgress.updateMany(enrolled);
  await database.enrollmentAction.updateMany(enrolled);
  await database.attendance.updateMany(enrolled);
  await database.attendanceDeclaration.updateMany(enrolled);
  await database.makeup.updateMany({ where: { originEnrollment: enrollment, deletedAt }, data });
  await database.pedagogicalAppointment.updateMany(owned);
  await database.makeupCoverage.updateMany({
    where: { appointment: { studentId }, deletedAt },
    data,
  });
  await database.semesterPlacement.updateMany(owned);
  await database.stagePlan.updateMany(owned);
  await database.stageAssessment.updateMany(owned);
  await database.assessmentFile.updateMany({
    where: { assessment: { studentId }, deletedAt },
    data,
  });
}

async function stampFollowUp(
  database: TransactionClient,
  { studentId, orderIds, stamp }: { studentId: string; orderIds: string[]; stamp: Stamp },
): Promise<void> {
  const deletedAt = stamp.from;
  const data = { deletedAt: stamp.to };
  const owned = { where: { studentId, deletedAt }, data };
  const candidate = {
    OR: [{ studentId }, { enrollment: { studentId } }],
  } satisfies Prisma.AdmissionCandidateWhereInput;
  await database.absenceContact.updateMany(owned);
  await database.pedagogicalOccurrence.updateMany(owned);
  await database.pedagogicalIntervention.updateMany(owned);
  await database.studentHealthPending.updateMany(owned);
  await database.note.updateMany(owned);
  // The private files keep their rows and objects; without the session nothing serves them.
  await database.studentDocumentSession.updateMany(owned);
  await database.generatedArtifact.updateMany({
    where: { OR: [{ studentId }, { orderId: { in: orderIds } }], deletedAt },
    data,
  });
  await database.entryVisit.updateMany({ where: { candidate, deletedAt }, data });
  await database.admissionCandidate.updateMany({ where: { ...candidate, deletedAt }, data });
}
