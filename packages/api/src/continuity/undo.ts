import { settleRegistrations } from "@lazuli/db/registrations";
import type { z } from "zod";
import { saoPauloDateOnly } from "@lazuli/domain";
import type { continuityUndoInputSchema } from "@lazuli/validators";
import { cancelScheduledAction } from "../enrollment/scheduled.js";
import { recordActivity } from "../activity/record.js";
import { withdrawPlacement } from "../semester-organization/publish.js";
import { dateOnly } from "../semester-organization/data.js";
import { badRequest, notFound } from "../trpc/errors.js";
import type { ContinuityContext } from "./data.js";
import { lockContinuity } from "./move.js";
import { INDIVIDUAL_MOVE, restoreProposals } from "./formation-proposal.js";
import type { Prisma } from "@lazuli/db";

const UNDO_REASON = "Mudança de turma desfeita na ficha do aluno.";

const entrySelect = {
  id: true,
  status: true,
  effectiveDate: true,
  enrollmentId: true,
  sourceEnrollmentId: true,
  enrollment: {
    select: {
      studentId: true,
      exitDate: true,
      deletedAt: true,
      entryDate: true,
      student: { select: { fullName: true } },
      class: { select: { portalClassName: true } },
    },
  },
  semesterEntries: {
    where: { deletedAt: null, publishedAt: { not: null } },
    take: 1,
    select: {
      id: true,
      version: true,
      revisions: { where: { action: INDIVIDUAL_MOVE }, take: 1, select: { id: true } },
    },
  },
} satisfies Prisma.EnrollmentActionSelect;
type Entry = Prisma.EnrollmentActionGetPayload<{ select: typeof entrySelect }> & {
  sourceEnrollmentId: string;
};

async function recordedEntry(
  { database }: ContinuityContext,
  { studentId, entryActionId }: z.infer<typeof continuityUndoInputSchema>,
): Promise<Entry> {
  const entry = await database.enrollmentAction.findFirst({
    where: {
      id: entryActionId,
      kind: "ENTRY",
      sourceEnrollmentId: { not: null },
      enrollment: { studentId },
    },
    select: entrySelect,
  });
  if (!entry?.sourceEnrollmentId || entry.enrollment.deletedAt || entry.status === "CANCELLED")
    throw notFound("Esta mudança já foi desfeita.");
  return { ...entry, sourceEnrollmentId: entry.sourceEnrollmentId };
}

async function takeBack(
  context: ContinuityContext,
  { entry, studentId, reason }: { entry: Entry; studentId: string; reason: string },
): Promise<void> {
  const placement = entry.semesterEntries[0];
  const scheduled =
    entry.status === "SCHEDULED" && dateOnly(entry.effectiveDate) > saoPauloDateOnly(context.now);
  if (scheduled && placement?.revisions.length === 0) {
    // The board published this one, so its proposal goes back to the board.
    await withdrawPlacement(context, { id: placement.id, version: placement.version, reason });
    return;
  }
  await (scheduled
    ? cancelScheduled(context, { entry, placementId: placement?.id })
    : reverseApplied(context, { entry, sourceEnrollmentId: entry.sourceEnrollmentId }));
  if (!(await restoreProposals(context, { studentId, moveId: entry.id, reason })))
    throw badRequest(
      "A proposta deste aluno mudou na Formação de turmas depois desta mudança. Ajuste-a por lá.",
    );
}

/** Takes back one recorded change of class, for whoever undoes it as part of something larger. */
export async function takeBackMove(
  context: ContinuityContext,
  input: { studentId: string; entryActionId: string; reason: string },
): Promise<Entry> {
  const entry = await recordedEntry(context, input);
  await takeBack(context, { entry, studentId: input.studentId, reason: input.reason });
  return entry;
}

/** Takes the student back to the class they came from, while nothing happened in the new one. */
export async function undoContinuity(
  context: ContinuityContext,
  input: z.infer<typeof continuityUndoInputSchema>,
): Promise<{ className: string }> {
  const { database } = context;
  await lockContinuity(context, { studentId: input.studentId });
  const entry = await takeBackMove(context, { ...input, reason: input.reason || UNDO_REASON });
  const source = await database.enrollment.findUniqueOrThrow({
    where: { id: entry.sourceEnrollmentId },
    select: { class: { select: { portalClassName: true } } },
  });
  await recordActivity(database, {
    context,
    action: "continuity.undo",
    details: {
      subject: { type: "student", id: input.studentId, name: entry.enrollment.student.fullName },
      description: `De ${entry.enrollment.class.portalClassName} de volta para ${source.class.portalClassName}.`,
    },
  });
  return { className: source.class.portalClassName };
}

async function sourceExit(
  { database }: ContinuityContext,
  entry: Entry,
): Promise<{ id: string } | null> {
  return database.enrollmentAction.findFirst({
    where: {
      enrollmentId: entry.sourceEnrollmentId,
      kind: "EXIT",
      status: entry.status,
      effectiveDate: entry.effectiveDate,
      deletedAt: null,
    },
    select: { id: true },
  });
}

async function cancelScheduled(
  context: ContinuityContext,
  { entry, placementId }: { entry: Entry; placementId: string | undefined },
): Promise<void> {
  const exit = await sourceExit(context, entry);
  for (const actionId of [entry.id, ...(exit ? [exit.id] : [])])
    await cancelScheduledAction({
      database: context.database,
      actionId,
      staffUserId: context.staffUser.id,
      now: context.now,
      ...(placementId ? { semesterPlacementId: placementId } : {}),
    });
}

/** Records made in the new class belong to it: they are never dropped to go back. */
export async function assertNothingRecorded(
  { database }: Pick<ContinuityContext, "database">,
  entry: {
    enrollmentId: string;
    /** Movements that came with the entry itself. */
    actionIds: string[];
    left: boolean;
    className: string;
    /** What to do instead. */
    instead?: string;
  },
): Promise<void> {
  const { enrollmentId } = entry;
  const [attendance, makeups, appointments, declarations, movements, progress] = await Promise.all([
    database.attendance.count({ where: { enrollmentId, deletedAt: null } }),
    database.makeup.count({ where: { originEnrollmentId: enrollmentId, deletedAt: null } }),
    database.pedagogicalAppointment.count({ where: { enrollmentId, deletedAt: null } }),
    database.attendanceDeclaration.count({ where: { enrollmentId } }),
    database.enrollmentAction.count({
      where: {
        id: { notIn: entry.actionIds },
        status: { in: ["SCHEDULED", "APPLIED"] },
        deletedAt: null,
        OR: [{ enrollmentId }, { sourceEnrollmentId: enrollmentId }],
      },
    }),
    database.pedagogicalProgress.findMany({
      where: { enrollmentId, deletedAt: null },
      select: {
        assessmentId: true,
        assessment: {
          select: {
            confirmedAt: true,
            grades: { where: { deletedAt: null }, take: 1, select: { id: true } },
            progressRecords: {
              where: { deletedAt: null, enrollmentId: { not: enrollmentId } },
              take: 1,
              select: { id: true },
            },
          },
        },
      },
    }),
  ]);
  const graded = progress.some(
    ({ assessment }) =>
      assessment &&
      assessment.progressRecords.length === 0 &&
      (assessment.confirmedAt || assessment.grades.length > 0),
  );
  if (
    entry.left ||
    progress.length > 1 ||
    graded ||
    attendance + makeups + appointments + declarations + movements > 0
  )
    throw badRequest(
      `Já há registros em ${entry.className}. ${entry.instead ?? "Para voltar, registre uma nova mudança de turma."}`,
    );
}

async function reverseApplied(
  context: ContinuityContext,
  { entry, sourceEnrollmentId }: { entry: Entry; sourceEnrollmentId: string },
): Promise<void> {
  const { database, now, staffUser } = context;
  await assertNothingRecorded(context, {
    enrollmentId: entry.enrollmentId,
    actionIds: [entry.id],
    left: entry.enrollment.exitDate !== null,
    className: entry.enrollment.class.portalClassName,
  });
  const source = await database.enrollment.findUniqueOrThrow({
    where: { id: sourceEnrollmentId },
    select: {
      class: { select: { status: true, deletedAt: true, portalClassName: true } },
      progressRecords: {
        where: { deletedAt: null, endDate: { not: null } },
        orderBy: { startDate: "desc" },
        take: 1,
        select: { id: true },
      },
    },
  });
  const [progress] = source.progressRecords;
  if (source.class.status !== "ACTIVE" || source.class.deletedAt || !progress)
    throw badRequest(
      `A turma ${source.class.portalClassName} foi arquivada, então o aluno não pode voltar para ela.`,
    );
  const exit = await sourceExit(context, entry);
  await database.pedagogicalProgress.updateMany({
    where: { enrollmentId: entry.enrollmentId, deletedAt: null },
    data: { deletedAt: now },
  });
  await database.enrollment.update({
    where: { id: entry.enrollmentId },
    data: { deletedAt: now },
  });
  await database.enrollment.update({
    where: { id: sourceEnrollmentId },
    data: { exitDate: null, exitReason: null },
  });
  await settleRegistrations(database, [entry.enrollment.studentId]);
  await database.pedagogicalProgress.update({
    where: { id: progress.id },
    data: { endDate: null, endReason: null },
  });
  await database.enrollmentAction.updateMany({
    where: { id: { in: [entry.id, ...(exit ? [exit.id] : [])] } },
    data: { status: "CANCELLED", cancelledAt: now, cancelledById: staffUser.id },
  });
}
