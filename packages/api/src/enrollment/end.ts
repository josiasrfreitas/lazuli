import { settleRegistrations } from "@lazuli/db/registrations";
import type { PlacementReviewDatabase } from "@lazuli/db/semester-placement-review";
import { cancelScheduledEntries } from "./cancel-scheduled-entries.js";
import { closeEnrollment, type CloseEnrollmentReason } from "./close.js";
import type { EnrollmentDatabase } from "./data.js";

type EndInput = {
  database: EnrollmentDatabase & PlacementReviewDatabase;
  enrollmentId: string;
  reason: CloseEnrollmentReason;
  effectiveDate: Date;
  staffUserId: string;
  now: Date;
};

/**
 * Ends an enrollment because the student is leaving, whatever was scheduled for it: a later
 * departure is replaced by this one, and a move to another class no longer happens.
 */
export async function endEnrollment(input: EndInput): Promise<void> {
  const { database, enrollmentId, now, staffUserId } = input;
  await cancelScheduledEntries(database, {
    entries: { sourceEnrollmentId: enrollmentId },
    reason: "Matrícula encerrada antes da mudança de turma.",
    now,
    staffUserId,
  });
  const scheduled = { enrollmentId, status: "SCHEDULED" } as const;
  await database.enrollmentAction.updateMany({
    where: { ...scheduled, kind: { in: ["PAUSE", "EXIT"] } },
    data: { status: "CANCELLED", cancelledAt: now, cancelledById: staffUserId },
  });
  // Today's entry may still wait for the worker, although the class already started.
  await database.enrollmentAction.updateMany({
    where: { ...scheduled, kind: { in: ["ENTRY", "RETURN"] } },
    data: { status: "APPLIED" },
  });
  const { exitDate } = await database.enrollment.findUniqueOrThrow({
    where: { id: enrollmentId },
    select: { exitDate: true },
  });
  await (exitDate
    ? bringExitForward(input, exitDate)
    : closeEnrollment({ ...input, allowPast: true }));
}

/** A transfer dated ahead has already closed the enrollment at that later date. */
async function bringExitForward(input: EndInput, from: Date): Promise<void> {
  const { database, enrollmentId, effectiveDate, reason, staffUserId } = input;
  await database.pedagogicalProgress.updateMany({
    where: { enrollmentId, deletedAt: null, endDate: from },
    data: { endDate: effectiveDate, endReason: reason },
  });
  const { studentId } = await database.enrollment.update({
    where: { id: enrollmentId },
    data: { exitDate: effectiveDate, exitReason: reason },
    select: { studentId: true },
  });
  await settleRegistrations(database, [studentId]);
  await database.enrollmentAction.create({
    data: {
      enrollmentId,
      kind: reason === "SUSPENDED" ? "PAUSE" : "EXIT",
      status: "APPLIED",
      effectiveDate,
      recordedById: staffUserId,
    },
  });
}
