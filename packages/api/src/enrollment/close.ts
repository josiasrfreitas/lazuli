import type { EnrollmentAction, Enrollment } from "@lazuli/db/prisma";
import { saoPauloDateOnly } from "@lazuli/domain";
import { dateOnlyUtc } from "./effective-date.js";
import { closeActiveEnrollment, loadActiveEnrollment, type EnrollmentDatabase } from "./data.js";
import { ENROLLMENT_ALREADY_CLOSED_MESSAGE } from "./errors.js";
import { badRequest } from "../trpc/errors.js";

export type CloseEnrollmentReason = "DROPPED" | "SUSPENDED" | "COMPLETED";

export type CloseEnrollmentResult = {
  enrollmentId: string;
  exitDate: Date;
  exitReason: CloseEnrollmentReason;
};

/**
 * Drops (`DROPPED`), pauses (`SUSPENDED`) or concludes (`COMPLETED`) a single enrollment (S-ENR-3): closes it and its active
 * `PedagogicalProgress` with the given reason, at today's date (`America/Sao_Paulo`). Makes no
 * billing change and does not touch `Student.status` — staff manage those via manual finance tools /
 * `students.setStatus`. Runs inside the caller's transaction so the deferred one-active-progress
 * invariant holds.
 */
export async function closeEnrollment(input: {
  database: EnrollmentDatabase;
  enrollmentId: string;
  reason: CloseEnrollmentReason;
  effectiveDate?: Date;
  /** The caller has checked the records after this past date. */
  allowPast?: boolean;
  staffUserId: string;
  now: Date;
}): Promise<CloseEnrollmentResult> {
  const active = await loadActiveEnrollment({
    database: input.database,
    enrollmentId: input.enrollmentId,
    notActiveMessage: ENROLLMENT_ALREADY_CLOSED_MESSAGE,
  });

  const today = saoPauloDateOnly(input.now);
  const effectiveDate = input.effectiveDate ?? new Date(today);
  const day = dateOnlyUtc(effectiveDate);
  if ((day < today && !input.allowPast) || day < dateOnlyUtc(active.entryDate)) {
    throw badRequest("A data efetiva deve ser hoje ou futura, após a entrada.");
  }
  assertCompletionDay(input, { day, today });
  const scheduled = await input.database.enrollmentAction.count({
    where: {
      enrollmentId: input.enrollmentId,
      kind: { in: ["PAUSE", "EXIT"] },
      status: "SCHEDULED",
    },
  });
  if (scheduled > 0) throw badRequest("Já existe uma saída programada para este vínculo.");
  const applies = day <= today;
  if (applies) {
    await closeActiveEnrollment({
      database: input.database,
      enrollmentId: input.enrollmentId,
      effectiveDate,
      reason: input.reason,
    });
  }
  await input.database.enrollmentAction.create({
    data: {
      enrollmentId: input.enrollmentId,
      kind: closureKind(input.reason),
      status: applies ? "APPLIED" : "SCHEDULED",
      effectiveDate,
      recordedById: input.staffUserId,
    },
  });

  return { enrollmentId: input.enrollmentId, exitDate: effectiveDate, exitReason: input.reason };
}

/** A scheduled action cannot carry this outcome, and it would be applied as a dropout. */
function assertCompletionDay(
  { reason, allowPast }: { reason: CloseEnrollmentReason; allowPast?: boolean },
  { day, today }: { day: string; today: string },
): void {
  if (reason === "COMPLETED" && (day > today || (day < today && !allowPast)))
    throw badRequest("A conclusão do curso é registrada com a data de hoje.");
}

function closureKind(
  reason: NonNullable<Enrollment["exitReason"]>,
): "PAUSE" | "EXIT" | "CORRECTION" {
  if (reason === "CORRECTION") return "CORRECTION";
  return reason === "SUSPENDED" ? "PAUSE" : "EXIT";
}
export function appliedClosureReason(
  action: Pick<EnrollmentAction, "kind" | "status" | "effectiveDate" | "exitReason"> & {
    enrollment: Pick<Enrollment, "exitDate" | "exitReason">;
  },
): Enrollment["exitReason"] {
  if (action.status !== "APPLIED" || action.kind === "CORRECTION") return null;
  const { exitDate, exitReason } = action.enrollment;
  const reason =
    action.exitReason ??
    (exitDate?.getTime() === action.effectiveDate.getTime() ? exitReason : null);
  return reason && closureKind(reason) === action.kind ? reason : null;
}
