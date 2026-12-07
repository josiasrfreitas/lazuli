import type { TransactionClient } from "@lazuli/db";
import { returnSemesterPlacementToReview } from "@lazuli/db/semester-placement-review";

const REASON = "Situação acadêmica encerrada antes da primeira entrada em turma.";

/** Called inside the status transaction while holding the enrollment lock for this student. */
export async function cancelFirstEntries(
  database: TransactionClient,
  { studentId, now, staffUserId }: { studentId: string; now: Date; staffUserId: string },
): Promise<void> {
  const entries = await database.enrollmentAction.findMany({
    where: {
      status: "SCHEDULED",
      kind: "ENTRY",
      deletedAt: null,
      sourceEnrollmentId: null,
      enrollment: { studentId, deletedAt: null, exitDate: null },
    },
    select: {
      id: true,
      enrollmentId: true,
      semesterEntries: {
        where: { publishedAt: { not: null } },
        include: { student: { select: { fullName: true } } },
      },
    },
  });
  for (const entry of entries) {
    const [published] = entry.semesterEntries;
    if (published) {
      await returnSemesterPlacementToReview(database, { row: published, reason: REASON, now });
    } else {
      await database.pedagogicalProgress.updateMany({
        where: { enrollmentId: entry.enrollmentId, deletedAt: null },
        data: { deletedAt: now },
      });
      await database.enrollment.update({
        where: { id: entry.enrollmentId },
        data: { deletedAt: now },
      });
      await database.admissionCandidate.updateMany({
        where: { enrollmentId: entry.enrollmentId, status: "ENROLLED", deletedAt: null },
        data: {
          enrollmentId: null,
          status: "WAITING",
          allocationPendingAt: now,
          allocationPendingReason: REASON,
        },
      });
    }
    await database.enrollmentAction.update({
      where: { id: entry.id },
      data: { status: "CANCELLED", cancelledAt: now, cancelledById: staffUserId },
    });
  }
}
