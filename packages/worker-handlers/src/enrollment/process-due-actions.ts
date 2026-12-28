import { lockRegistrations, settleRegistrations } from "@lazuli/db/registrations";
import type { DatabaseClient, Prisma, TransactionClient } from "@lazuli/db";
import { placementProgressEnd, saoPauloDateOnly } from "@lazuli/domain";

import { canApplyEntry } from "./contract-coverage.js";
import { reconcileDueSemesterPlacements } from "./semester-placements.js";

type Database = TransactionClient;
type DueAction = Prisma.EnrollmentActionGetPayload<{ select: typeof actionSelection }>;

const actionSelection = {
  id: true,
  enrollmentId: true,
  sourceEnrollmentId: true,
  kind: true,
  effectiveDate: true,
  exitReason: true,
  justification: true,
} satisfies Prisma.EnrollmentActionSelect;

/** A bounded batch must carry both halves of a published semester movement. */
async function dueActions(database: Database, today: Date): Promise<DueAction[]> {
  const batch = await database.enrollmentAction.findMany({
    where: { status: "SCHEDULED", effectiveDate: { lte: today } },
    select: actionSelection,
    orderBy: [{ effectiveDate: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    take: 100,
  });
  const ids = batch.map((action) => action.id);
  if (ids.length === 0) return batch;
  const pairs = await database.semesterPlacement.findMany({
    where: {
      publishedAt: { not: null },
      OR: [{ entryActionId: { in: ids } }, { sourceExitActionId: { in: ids } }],
    },
    select: { entryActionId: true, sourceExitActionId: true },
  });
  const pairedIds = pairs
    .flatMap((pair) => [pair.entryActionId, pair.sourceExitActionId])
    .filter((id): id is string => id !== null && !ids.includes(id));
  if (pairedIds.length === 0) return batch;
  const remaining = await database.enrollmentAction.findMany({
    where: { id: { in: pairedIds }, status: "SCHEDULED", effectiveDate: { lte: today } },
    select: actionSelection,
  });
  return [...batch, ...remaining];
}

/** Applies due actions once; the action status is the concurrency guard across workers. */
export async function processDueEnrollmentActions(input: {
  database: Database;
  now: Date;
}): Promise<number> {
  const today = new Date(saoPauloDateOnly(input.now));
  await reconcileDueSemesterPlacements(input.database, { today, now: input.now });
  const due = await dueActions(input.database, today);
  const students = await studentsOf(input.database, due);
  await lockRegistrations(input.database, students);
  let applied = 0;
  for (const action of due) {
    const startsMembership = action.kind === "ENTRY" || action.kind === "RETURN";
    if (startsMembership && (await withdrawnEntry(input, action))) continue;
    const claimed = await input.database.enrollmentAction.updateMany({
      where: { id: action.id, status: "SCHEDULED" },
      data: { status: "APPLIED" },
    });
    if (claimed.count === 0) continue;
    if ((action.kind === "PAUSE" || action.kind === "EXIT") && !(await applyExit(input, action)))
      continue;
    if (startsMembership) await activateStudent(input.database, action);
    applied += 1;
  }
  await settleRegistrations(input.database, students);
  return applied;
}

async function studentsOf(database: Database, due: DueAction[]): Promise<string[]> {
  const rows = await database.enrollment.findMany({
    where: { id: { in: due.map((action) => action.enrollmentId) } },
    select: { studentId: true },
  });
  return rows.map((row) => row.studentId);
}

async function activateStudent(database: Database, action: DueAction): Promise<void> {
  await database.student.updateMany({
    where: {
      status: { not: "ACTIVE" },
      enrollments: { some: { id: action.enrollmentId, deletedAt: null, exitDate: null } },
    },
    data: { status: "ACTIVE" },
  });
}

/** An entry that can no longer happen leaves the schedule instead of being applied. */
async function withdrawnEntry(
  input: { database: Database; now: Date },
  action: DueAction,
): Promise<boolean> {
  if (await canApplyEntry(input.database, action)) return returnedForReview(input, action);
  await cancelIneligibleEntry(input, action);
  return true;
}

/**
 * A student who has left for good comes back only through an entry that staff scheduled knowing it,
 * which carries a note. An older one is withdrawn, and the log tells staff to decide.
 */
async function returnedForReview(
  input: { database: Database; now: Date },
  action: DueAction,
): Promise<boolean> {
  if (action.justification) return false;
  const { student, class: schoolClass } = await input.database.enrollment.findUniqueOrThrow({
    where: { id: action.enrollmentId },
    select: {
      student: { select: { id: true, fullName: true, status: true } },
      class: { select: { portalClassName: true } },
    },
  });
  if (student.status !== "DROPPED" && student.status !== "COMPLETED") return false;
  await cancelIneligibleEntry(input, action);
  await input.database.activityEvent.create({
    data: {
      actorName: "Sistema",
      area: "PEDAGOGICAL",
      action: "enrollment.entryRequiresReview",
      title: "Entrada em turma não aplicada: confira",
      subjectType: "student",
      subjectId: student.id,
      subjectName: student.fullName,
      description: `A entrada na turma ${schoolClass.portalClassName} tinha sido agendada antes de o aluno sair da escola. Se ele vai voltar, coloque-o na turma de novo.`,
      occurredAt: input.now,
      deduplicationKey: `enrollment-review:${action.id}`,
    },
  });
  return true;
}

async function cancelIneligibleEntry(
  input: { database: Database; now: Date },
  action: DueAction,
): Promise<void> {
  const cancelled = await input.database.enrollmentAction.updateMany({
    where: { id: action.id, status: "SCHEDULED" },
    data: { status: "CANCELLED", cancelledAt: input.now },
  });
  if (cancelled.count) {
    await input.database.pedagogicalProgress.updateMany({
      where: { enrollmentId: action.enrollmentId, deletedAt: null },
      data: { deletedAt: input.now },
    });
    await input.database.enrollment.update({
      where: { id: action.enrollmentId },
      data: { deletedAt: input.now },
    });
  }
}
async function applyExit(
  input: { database: Database; now: Date },
  action: DueAction,
): Promise<boolean> {
  const reason = exitReason(action);
  const enrollment = await input.database.enrollment.findUnique({
    where: { id: action.enrollmentId },
    select: { exitDate: true, deletedAt: true },
  });
  if (enrollment?.deletedAt !== null || enrollment.exitDate !== null) {
    await input.database.enrollmentAction.update({
      where: { id: action.id },
      data: { status: "CANCELLED", cancelledAt: input.now },
    });
    return false;
  }
  const placement = await input.database.semesterPlacement.findFirst({
    where: { sourceExitActionId: action.id, publishedAt: { not: null }, deletedAt: null },
    select: { mode: true },
  });
  await input.database.pedagogicalProgress.updateMany({
    where: { enrollmentId: action.enrollmentId, endDate: null, deletedAt: null },
    data: {
      endDate: action.effectiveDate,
      // Leaving for the next class also says whether the stage was finished or will be repeated.
      endReason: placement ? placementProgressEnd(placement.mode) : reason,
    },
  });
  await input.database.enrollment.update({
    where: { id: action.enrollmentId },
    data: { exitDate: action.effectiveDate, exitReason: reason },
  });
  return true;
}

function exitReason(action: DueAction): "SUSPENDED" | "TRANSFERRED" | "DROPPED" {
  if (action.kind === "PAUSE") return "SUSPENDED";
  return action.exitReason === "TRANSFERRED" ? "TRANSFERRED" : "DROPPED";
}

/** Drain scheduled actions in atomic batches. Contract expiry alone does not confirm departure. */
export async function processAllDueEnrollmentActions(input: {
  database: DatabaseClient;
  now: Date;
}): Promise<void> {
  const today = new Date(saoPauloDateOnly(input.now));
  for (;;) {
    const pending = await input.database.enrollmentAction.findFirst({
      where: { status: "SCHEDULED", effectiveDate: { lte: today } },
      select: { id: true },
    });
    if (!pending) break;
    await input.database.$transaction(
      (database) => processDueEnrollmentActions({ database, now: input.now }),
      { timeout: 30_000 },
    );
  }
}
