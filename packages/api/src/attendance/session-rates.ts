import type { TransactionClient } from "@lazuli/db";
import { loadRecordSession, type RecordContext } from "../class-records/data.js";
import { notFound } from "../trpc/errors.js";
import { computeEnrollmentsPercentInWindow } from "./percent.js";

export type SessionAttendanceRate = {
  enrollmentId: string;
  /** Fraction in [0, 1], or null when no session of the semester has been held yet. */
  percent: number | null;
  heldSessions: number;
  presentCount: number;
  flagged: boolean;
};

/**
 * Semester attendance of every student on a lesson's roster, read in one batch. Access follows
 * the lesson itself: whoever may open the class record may see its roster's attendance.
 */
export async function readSessionAttendanceRates(
  context: RecordContext & { database: TransactionClient },
  sessionId: string,
): Promise<SessionAttendanceRate[]> {
  const session = await loadRecordSession(context, sessionId);
  const group = await context.database.class.findFirst({
    where: { id: session.classId, deletedAt: null },
    select: { semester: { select: { startDate: true, endDate: true } } },
  });
  if (!group) throw notFound("Turma não encontrada.");
  const enrollments = await context.database.enrollment.findMany({
    where: {
      classId: session.classId,
      deletedAt: null,
      entryDate: { lte: session.date },
      OR: [{ exitDate: null }, { exitDate: { gt: session.date } }],
    },
    select: { id: true, classId: true, entryDate: true, exitDate: true },
  });
  const rates = await computeEnrollmentsPercentInWindow({
    database: context.database,
    values: { enrollments, semester: group.semester },
  });
  return enrollments.map((enrollment) => {
    const rate = rates.get(enrollment.id);
    return {
      enrollmentId: enrollment.id,
      percent: rate?.percent ?? null,
      heldSessions: rate?.heldSessions ?? 0,
      presentCount: rate?.presentCount ?? 0,
      flagged: rate?.flagged ?? false,
    };
  });
}
