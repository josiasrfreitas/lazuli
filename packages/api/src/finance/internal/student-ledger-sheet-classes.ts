import type { TransactionClient } from "@lazuli/db";
import type { EnrollmentExitReason } from "@lazuli/db/prisma";
import { settleRegistrations } from "@lazuli/db/registrations";
import type { LedgerEnrollment, LedgerSheet } from "@lazuli/validators";
import type { StaffUser } from "../../trpc/context.js";
import type { ContinuityContext } from "../../continuity/data.js";
import { confirmProposals, restoreProposals } from "../../continuity/formation-proposal.js";
import { lockContinuity, moveStudent, recordMoveActivity } from "../../continuity/move.js";
import { targetRoom } from "../../continuity/target.js";
import { assertNothingRecorded, takeBackMove } from "../../continuity/undo.js";
import {
  activateEnrolledStudent,
  comebackNote,
  loadEnrollableClass,
  openEnrollmentAtStage,
  resolveInitialStageId,
} from "../../enrollment/data.js";
import { badRequest, conflict } from "../../trpc/errors.js";
import type { LedgerContext } from "./student-ledger-context.js";
import type { Facts } from "./student-ledger-facts.js";
import type { WrittenSheet } from "./student-ledger-sheet-record.js";
import { toDateOnly, type FinanceDatabase } from "./shared.js";

type Stay = LedgerEnrollment["classes"][number];
type Move = NonNullable<LedgerSheet["move"]>;
type Entered = { sheet: LedgerSheet; written: WrittenSheet };

/** A save runs in a transaction, which has every table and not only the ones finance names. */
const wholeOf = (database: FinanceDatabase): TransactionClient => database as TransactionClient;

async function continuityOf({ database, actor, now }: LedgerContext): Promise<ContinuityContext> {
  const staffUser: StaffUser = await database.user.findUniqueOrThrow({
    where: { id: actor.id },
    select: { id: true, name: true, email: true, role: true, isEnabled: true },
  });
  return { database: wholeOf(database), staffUser, now };
}

/**
 * The class formation holds its semesters before any student. A save that can reach it takes them
 * in the same order, or the two could wait for each other.
 */
export async function holdFormation({
  database,
  values: { studentId, sheet },
}: {
  database: FinanceDatabase;
  values: { studentId: string; sheet?: LedgerSheet | undefined };
}): Promise<void> {
  const whole = wholeOf(database);
  if (!sheet) {
    const written = await database.$queryRaw<object[]>`
      SELECT 1 FROM student_ledger_changes
      WHERE student_id = ${studentId}::uuid AND sheet IS NOT NULL LIMIT 1
    `;
    if (written.length === 0) return;
  }
  const room = sheet?.move && (await targetRoom({ database: whole }, sheet.move.target));
  await lockContinuity({ database: whole }, { studentId, semesterId: room?.semester.id });
}

/** The change of class that Renovar always made, from the class of today to the new one. */
async function moveInto(
  context: LedgerContext,
  { written, move, fresh }: { written: WrittenSheet; move: Move; fresh: Stay[] },
): Promise<Stay | undefined> {
  const { database, studentId } = context;
  const { target, effectiveDate, sourceProgressId, kind } = move;
  const stay =
    "classId" in target ? fresh.find(({ classId }) => classId === target.classId) : fresh[0];
  if (stay && stay.from !== effectiveDate)
    throw badRequest("A entrada na turma nova e a mudança de turma têm datas diferentes.");
  const continuity = await continuityOf(context);
  const result = await moveStudent(continuity, {
    studentId,
    move,
    enrollmentId: stay?.id,
    moveId: written.moveId,
  });
  // One recorded before this save is not of this save, and stays when it is undone.
  if (stay) written.entryActionId = result.entryActionId;
  else if (result.status === "MOVED" && !result.entryActionId)
    written.leftProgressId = sourceProgressId;
  const student = await database.student.findUniqueOrThrow({
    where: { id: studentId },
    select: { id: true, fullName: true },
  });
  await recordMoveActivity(continuity, { student, move: result, kind });
  return stay;
}

/** A class of the past is written with its first and its last day, even if it was archived since. */
async function recordPastClass(
  { database, studentId, now, actor }: LedgerContext,
  input: { stay: Stay & { to: string }; stageId: string; exitReason: EnrollmentExitReason },
): Promise<string[]> {
  const { stay, stageId, exitReason } = input;
  const [entryDate, exitDate] = [toDateOnly(stay.from), toDateOnly(stay.to)];
  const data = { studentId, classId: stay.classId, entryDate, exitDate, exitReason };
  // The database takes nobody new in an archived class, but gives back who was in it.
  await database.enrollment.upsert({
    where: { id: stay.id, deletedAt: {} },
    create: { id: stay.id, ...data, deletedAt: now },
    update: data,
  });
  await database.enrollment.update({
    where: { id: stay.id, deletedAt: {} },
    data: { deletedAt: null },
  });
  await database.pedagogicalProgress.create({
    data: {
      enrollmentId: stay.id,
      stageId,
      startDate: entryDate,
      endDate: exitDate,
      endReason: exitReason,
    },
  });
  const by = { enrollmentId: stay.id, status: "APPLIED", recordedById: actor.id } as const;
  const entry = await database.enrollmentAction.create({
    data: { ...by, kind: "ENTRY", effectiveDate: entryDate },
  });
  const exit = await database.enrollmentAction.create({
    data: { ...by, kind: "EXIT", effectiveDate: exitDate, exitReason },
  });
  await settleRegistrations(database, [studentId]);
  return [entry.id, exit.id];
}

async function openClass(
  { database, studentId, today, actor }: LedgerContext,
  { stay, stageId }: { stay: Stay; stageId: string },
): Promise<string[]> {
  const entryDate = toDateOnly(stay.from);
  const justification = await comebackNote({ database, studentId });
  await loadEnrollableClass({ database, classId: stay.classId });
  await openEnrollmentAtStage({
    database,
    enrollmentId: stay.id,
    studentId,
    classId: stay.classId,
    entryDate,
    stageId,
    capacityOverrideReason: undefined,
    contractPending: true,
  });
  const scheduled = stay.from > today;
  const entry = await database.enrollmentAction.create({
    data: {
      enrollmentId: stay.id,
      kind: "ENTRY",
      status: scheduled ? "SCHEDULED" : "APPLIED",
      effectiveDate: entryDate,
      recordedById: actor.id,
      justification,
    },
  });
  if (!scheduled) await activateEnrolledStudent(database, studentId);
  return [entry.id];
}

async function enterClass(
  context: LedgerContext,
  { sheet, stay, last }: { sheet: LedgerSheet; stay: Stay; last: boolean },
): Promise<string[]> {
  const { database } = context;
  const schoolClass = await database.class.findUnique({
    where: { id: stay.classId },
    select: {
      id: true,
      status: true,
      scheduleType: true,
      sharedStageId: true,
      semesterId: true,
      capacity: true,
    },
  });
  if (!schoolClass) throw badRequest(`A turma ${stay.name} não existe mais. Escolha outra.`);
  const stageId = await resolveInitialStageId({
    database,
    classRow: schoolClass,
    stageId:
      schoolClass.scheduleType === "PERSONALIZED"
        ? sheet.stages?.find(({ stayId }) => stayId === stay.id)?.stageId
        : undefined,
  });
  const { to } = stay;
  if (to === null) return openClass(context, { stay, stageId });
  return recordPastClass(context, {
    stay: { ...stay, to },
    stageId,
    exitReason: last ? "COMPLETED" : "TRANSFERRED",
  });
}

/** An id that is already of something else would write over it. */
async function assertFree({ database, studentId }: LedgerContext, stays: Stay[]): Promise<void> {
  const taken = await database.enrollment.findMany({
    where: { id: { in: stays.map(({ id }) => id) }, deletedAt: {} },
    select: { id: true, studentId: true, classId: true, deletedAt: true },
  });
  const mistaken = taken.some(
    (row) =>
      row.deletedAt === null ||
      row.studentId !== studentId ||
      stays.find(({ id }) => id === row.id)?.classId !== row.classId,
  );
  if (mistaken) throw conflict("Uma das turmas novas já foi salva. Atualize a página.");
}

const statusOf = async ({
  database,
  studentId,
}: LedgerContext): Promise<NonNullable<WrittenSheet["status"]>["before"]> => {
  const { status } = await database.student.findUniqueOrThrow({
    where: { id: studentId },
    select: { status: true },
  });
  return status;
};

async function enterFresh(
  context: LedgerContext,
  { sheet, written, classes }: Entered & { classes: Stay[] },
): Promise<void> {
  const { database, studentId } = context;
  const known = await database.enrollment.findMany({ where: { studentId }, select: { id: true } });
  const ids = new Set(known.map(({ id }) => id));
  const fresh = classes
    .filter(({ id }) => !ids.has(id))
    .toSorted((left, right) => left.from.localeCompare(right.from));
  await assertFree(context, fresh);
  const moved = sheet.move && (await moveInto(context, { written, move: sheet.move, fresh }));
  for (const [index, stay] of fresh.entries()) {
    if (stay === moved) continue;
    const last = index === fresh.length - 1;
    const actionIds = await enterClass(context, { sheet, stay, last });
    written.stays.push({ stayId: stay.id, to: stay.to, actionIds });
  }
}

/**
 * A class entered on the turning day gets a record of its own before it is linked by hand. It is
 * not of the preview, and the history of a save already undone would keep it from leaving.
 */
async function dropOwnRecords(
  { database, studentId }: LedgerContext,
  { classes, wanted }: { classes: Stay[]; wanted: Facts },
): Promise<void> {
  const previewed = new Set(wanted.enrollments.map(({ id }) => id));
  const ids = classes.map(({ id }) => id).filter((id) => !previewed.has(id));
  const rows = await database.registration.findMany({
    where: {
      id: { in: ids },
      studentId,
      backfillReason: { not: null },
      createdById: null,
      updatedById: null,
    },
    select: { id: true },
  });
  const own = rows.map(({ id }) => id);
  if (own.length === 0) return;
  await database.registrationEnrollment.deleteMany({ where: { registrationId: { in: own } } });
  await database.$executeRaw`DELETE FROM registrations WHERE id = ANY(${own}::uuid[])`;
}

/** After an ending took the student out of the classes of before, so the two never overlap. */
export async function enterClasses(context: LedgerContext, wanted: Facts): Promise<void> {
  const { database, studentId, sheet, written } = context;
  // An enrollment that only gets its contract already has its classes.
  if (!sheet || !written || written.onlyContract) return;
  const enrollment = wanted.enrollments.find(({ id }) => id === sheet.enrollmentId)!;
  const { id: registrationId, classes, agreed, start, end } = enrollment;
  const before = await statusOf(context);
  await enterFresh(context, { sheet, written, classes });
  for (const { id: enrollmentId } of classes) {
    const link = { registrationId, enrollmentId };
    await database.registrationEnrollment.upsert({
      where: { registrationId_enrollmentId: link },
      create: link,
      update: { backfillReason: null },
    });
  }
  await dropOwnRecords(context, { classes, wanted });
  await settleRegistrations(database, [studentId]);
  if (sheet.renews && agreed)
    await confirmProposals(await continuityOf(context), {
      studentId,
      startsOn: start,
      endsOn: end,
      moveId: written.moveId,
    });
  const after = await statusOf(context);
  written.status = before === after ? null : { before, after };
}

/** The stage goes on in the class it never left, unless it already moved again. */
async function returnStage({ database, now }: LedgerContext, progressId: string): Promise<void> {
  const { enrollmentId, endDate } = await database.pedagogicalProgress.findUniqueOrThrow({
    where: { id: progressId },
    select: { enrollmentId: true, endDate: true },
  });
  const later = await database.pedagogicalProgress.findMany({
    where: { enrollmentId, ...(endDate && { startDate: { gt: endDate } }) },
    select: { id: true, endDate: true, assessmentId: true },
  });
  if (!endDate || later.length !== 1 || later[0]!.endDate || later[0]!.assessmentId)
    throw conflict("O estágio deste aluno mudou depois. Ajuste o estágio na ficha dele primeiro.");
  await database.pedagogicalProgress.update({
    where: { id: later[0]!.id },
    data: { deletedAt: now },
  });
  await database.pedagogicalProgress.update({
    where: { id: progressId },
    data: { endDate: null, endReason: null },
  });
}

async function leaveStay(
  context: LedgerContext,
  { stayId, to, actionIds }: WrittenSheet["stays"][number],
): Promise<void> {
  const { database, now, actor } = context;
  const row = await database.enrollment.findFirst({
    where: { id: stayId },
    select: { exitDate: true, class: { select: { portalClassName: true } } },
  });
  if (!row) throw conflict("Uma das turmas desta matrícula já saiu por outra tela.");
  await assertNothingRecorded(
    { database: wholeOf(database) },
    {
      enrollmentId: stayId,
      actionIds,
      left: (row.exitDate?.getTime() ?? null) !== (to === null ? null : toDateOnly(to).getTime()),
      className: row.class.portalClassName,
      instead: "Encerre a matrícula em vez de desfazer.",
    },
  );
  await database.pedagogicalProgress.updateMany({
    where: { enrollmentId: stayId, deletedAt: null },
    data: { deletedAt: now },
  });
  await database.enrollment.update({ where: { id: stayId }, data: { deletedAt: now } });
  await database.enrollmentAction.updateMany({
    where: { id: { in: actionIds } },
    data: { status: "CANCELLED", cancelledAt: now, cancelledById: actor.id },
  });
}

/** Before anything else comes back: the student leaves the new classes for the ones of before. */
export async function takeBackClasses(
  context: LedgerContext,
  { sheet, keepsStatus }: { sheet: WrittenSheet; keepsStatus: boolean },
): Promise<void> {
  const { database, studentId, text } = context;
  const { moveId, entryActionId, leftProgressId, stays, status } = sheet;
  const continuity = await continuityOf(context);
  if (!(await restoreProposals(continuity, { studentId, moveId, reason: text })))
    throw badRequest(
      "A proposta deste aluno mudou na Formação de turmas depois desta matrícula. Ajuste-a por lá.",
    );
  if (entryActionId) await takeBackMove(continuity, { studentId, entryActionId, reason: text });
  if (leftProgressId) await returnStage(context, leftProgressId);
  for (const stay of stays) await leaveStay(context, stay);
  await settleRegistrations(database, [studentId]);
  // An ending of the same save brings the situation back by itself.
  if (status && !keepsStatus)
    await database.student.updateMany({
      where: { id: studentId, status: status.after },
      data: { status: status.before },
    });
}
