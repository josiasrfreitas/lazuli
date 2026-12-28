import { settleRegistrations } from "@lazuli/db/registrations";
import type { TransactionClient } from "@lazuli/db";
import type { Enrollment, PedagogicalProgress } from "@lazuli/db/prisma";
import { membershipSelect } from "./returning-seats.js";

type Database = Pick<
  TransactionClient,
  | "$queryRaw"
  | "admissionCandidate"
  | "enrollment"
  | "enrollmentAction"
  | "pedagogicalProgress"
  | "semesterPlacementRevision"
>;
type Stamped = {
  studentId: string;
  /** The instant of the operation being undone, which it stamped on every row it touched. */
  at: Date;
};

/** Civil dates, `YYYY-MM-DD`, as they were before the enrollment ended. */
export type PreviousExit = {
  enrollmentId: string;
  exitDate: string | null;
  exitReason: Enrollment["exitReason"];
  progress: { id: string; endDate: string | null; endReason: PedagogicalProgress["endReason"] }[];
};

export type ReopenedMembership = {
  id: string;
  entryDate: Date;
  exitDate: Date | null;
  class: {
    id: string;
    portalClassName: string;
    scheduleType: string;
    capacity: number;
    status: string;
  };
};

/** The database refuses reopening in an archived class, so those stay in the history. */
export async function closedMemberships(
  database: Database,
  { studentId, ids }: { studentId: string; ids: string[] },
): Promise<{ open: ReopenedMembership[]; archived: ReopenedMembership[] }> {
  const rows = await database.enrollment.findMany({
    where: { id: { in: ids }, studentId, deletedAt: null, exitDate: { not: null } },
    select: membershipSelect,
    orderBy: { id: "asc" },
  });
  const archived = rows.filter((row) => row.class.status === "ARCHIVED");
  return { open: rows.filter((row) => row.class.status !== "ARCHIVED"), archived };
}

/** Takes back the closure: the exit and the stage are again as they were before it. */
export async function reopenEnrollment(
  database: Database,
  {
    membership,
    previous,
    staffUserId,
    now,
  }: {
    membership: ReopenedMembership;
    /** Absent in terminations from before it was recorded, whose enrollments had no exit. */
    previous: PreviousExit | undefined;
    staffUserId: string;
    now: Date;
  },
): Promise<void> {
  const { id, exitDate } = membership;
  const progress = previous?.progress ?? (await lastProgress(database, { id, exitDate }));
  const closure = await database.enrollmentAction.findFirst({
    where: { enrollmentId: id, kind: { in: ["EXIT", "PAUSE"] }, status: "APPLIED" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true },
  });
  const { studentId } = await database.enrollment.update({
    where: { id },
    data: {
      exitDate: previous?.exitDate ? new Date(previous.exitDate) : null,
      exitReason: previous?.exitReason ?? null,
    },
    select: { studentId: true },
  });
  await settleRegistrations(database, [studentId]);
  for (const { id: progressId, endDate, endReason } of progress)
    await database.pedagogicalProgress.update({
      where: { id: progressId },
      data: { endDate: endDate ? new Date(endDate) : null, endReason },
    });
  if (closure)
    await database.enrollmentAction.update({
      where: { id: closure.id },
      data: { status: "CANCELLED", cancelledAt: now, cancelledById: staffUserId },
    });
}

async function lastProgress(
  database: Database,
  { id, exitDate }: Pick<ReopenedMembership, "id" | "exitDate">,
): Promise<PreviousExit["progress"]> {
  const progress = await database.pedagogicalProgress.findFirst({
    where: { enrollmentId: id, deletedAt: null, endDate: exitDate },
    orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
    select: { id: true },
  });
  return progress ? [{ id: progress.id, endDate: null, endReason: null }] : [];
}

/**
 * Entries, returns and departures that the operation cancelled. Those of a published next period
 * went back to its review and are published again from there.
 */
export async function cancelledMovements(
  database: Database,
  { studentId, at }: Stamped,
): Promise<{ actionIds: string[]; memberships: ReopenedMembership[]; toRepublish: number }> {
  const reviews = await database.semesterPlacementRevision.findMany({
    where: { createdAt: at, action: "REQUIRES_REVIEW", placement: { studentId } },
    select: { snapshot: true },
  });
  const published = reviews.flatMap(({ snapshot }) =>
    typeof snapshot === "object" && snapshot !== null && !Array.isArray(snapshot)
      ? [snapshot.entryActionId, snapshot.sourceExitActionId]
      : [],
  );
  const actions = await database.enrollmentAction.findMany({
    where: {
      id: { notIn: published.filter((id) => typeof id === "string") },
      status: "CANCELLED",
      cancelledAt: at,
      deletedAt: null,
      enrollment: { studentId },
    },
    select: { id: true, enrollmentId: true },
  });
  const memberships = await database.enrollment.findMany({
    where: { id: { in: actions.map((row) => row.enrollmentId) }, deletedAt: at },
    select: membershipSelect,
  });
  return {
    actionIds: actions.map(({ id }) => id),
    memberships,
    toRepublish: reviews.length,
  };
}

export async function restoreMovements(
  database: Database,
  {
    studentId,
    at,
    actionIds,
    memberships,
  }: Stamped & { actionIds: string[]; memberships: ReopenedMembership[] },
): Promise<void> {
  const ids = memberships.map(({ id }) => id);
  await database.enrollment.updateMany({
    where: { id: { in: ids }, deletedAt: at },
    data: { deletedAt: null },
  });
  await settleRegistrations(database, [studentId]);
  await database.pedagogicalProgress.updateMany({
    where: { enrollmentId: { in: ids }, deletedAt: at },
    data: { deletedAt: null },
  });
  await database.enrollmentAction.updateMany({
    where: { id: { in: actionIds } },
    data: { status: "SCHEDULED", cancelledAt: null, cancelledById: null },
  });
  const [first] = ids;
  if (first)
    await database.admissionCandidate.updateMany({
      where: { studentId, status: "WAITING", enrollmentId: null, allocationPendingAt: at },
      data: {
        status: "ENROLLED",
        enrollmentId: first,
        allocationPendingAt: null,
        allocationPendingReason: null,
      },
    });
}
