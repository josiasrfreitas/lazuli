import { settleRegistrations } from "@lazuli/db/registrations";
import type { Prisma } from "@lazuli/db";
import {
  returnSemesterPlacementToReview,
  type PlacementReviewDatabase,
} from "@lazuli/db/semester-placement-review";

/** Withdraws class entries that have not started. The caller holds the student's enrollment lock. */
export async function cancelScheduledEntries(
  database: PlacementReviewDatabase,
  {
    entries: scope,
    reason,
    now,
    staffUserId,
  }: { entries: Prisma.EnrollmentActionWhereInput; reason: string; now: Date; staffUserId: string },
): Promise<void> {
  const entries = await database.enrollmentAction.findMany({
    where: {
      AND: scope,
      status: "SCHEDULED",
      kind: { in: ["ENTRY", "RETURN"] },
      deletedAt: null,
      enrollment: { deletedAt: null, exitDate: null },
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
      await returnSemesterPlacementToReview(database, { row: published, reason, now });
    } else {
      await database.pedagogicalProgress.updateMany({
        where: { enrollmentId: entry.enrollmentId, deletedAt: null },
        data: { deletedAt: now },
      });
      const { studentId } = await database.enrollment.update({
        where: { id: entry.enrollmentId },
        data: { deletedAt: now },
        select: { studentId: true },
      });
      await settleRegistrations(database, [studentId]);
      await database.admissionCandidate.updateMany({
        where: { enrollmentId: entry.enrollmentId, status: "ENROLLED", deletedAt: null },
        data: {
          enrollmentId: null,
          status: "WAITING",
          allocationPendingAt: now,
          allocationPendingReason: reason,
        },
      });
    }
    await database.enrollmentAction.update({
      where: { id: entry.id },
      data: { status: "CANCELLED", cancelledAt: now, cancelledById: staffUserId },
    });
  }
}
