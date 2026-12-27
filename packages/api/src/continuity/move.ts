import { TRPCError } from "@trpc/server";
import { continuityProgressEnd, saoPauloDateOnly } from "@lazuli/domain";
import type { ContinuityMoveInput } from "@lazuli/validators";
import { closeAndOpenProgress } from "../enrollment/advance.js";
import {
  activateEnrolledStudent,
  closeActiveEnrollment,
  comebackNote,
  lockStudentEnrollment,
  openEnrollmentAtStage,
} from "../enrollment/data.js";
import { dateOnly } from "../semester-organization/data.js";
import { recordActivity } from "../activity/record.js";
import { badRequest, notFound } from "../trpc/errors.js";
import { studySelect, type ContinuityContext, type Study } from "./data.js";
import { settleProposals } from "./formation-proposal.js";
import { entryFrom } from "./recorded-move.js";
import { moveTarget, targetRoom, type Target } from "./target.js";

export type MoveResult = {
  /** Null when the class is only planned, or the stage changed inside the same class. */
  entryActionId: string | null;
  status: "MOVED" | "SCHEDULED" | "PLANNED";
  className: string;
  stage: string;
  effectiveDate: string;
};

const MOVE_DESCRIPTIONS = {
  ADVANCE: "Subiu de estágio",
  REPEAT: "Repete o estágio",
  TRANSFER: "Só mudou de turma",
} as const;

export async function recordMoveActivity(
  context: ContinuityContext,
  input: {
    student: { id: string; fullName: string };
    move: MoveResult;
    kind: ContinuityMoveInput["kind"];
  },
): Promise<void> {
  const { student, move, kind } = input;
  const { className, stage, effectiveDate, entryActionId } = move;
  await recordActivity(context.database, {
    context,
    action: "continuity.move",
    details: {
      subject: { type: "student", id: student.id, name: student.fullName },
      description: `${MOVE_DESCRIPTIONS[kind]}: ${className}, ${stage}, a partir de ${effectiveDate.split("-").toReversed().join("/")}.`,
      ...(entryActionId ? { deduplicationKey: `continuity.move:${entryActionId}` } : {}),
    },
  });
}

/** The formation locks its semester before the student; every semester touched follows that order. */
export async function lockContinuity(
  { database }: Pick<ContinuityContext, "database">,
  { studentId, semesterId }: { studentId: string; semesterId?: string | undefined },
): Promise<void> {
  const proposals = await database.semesterPlacement.findMany({
    where: { studentId, deletedAt: null },
    select: { semesterId: true },
  });
  const semesters = new Set([
    ...proposals.map((row) => row.semesterId),
    ...(semesterId ? [semesterId] : []),
  ]);
  for (const id of [...semesters].toSorted())
    await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`semester-organization:${id}`}, 0))`;
  await lockStudentEnrollment(database, studentId);
}

export async function moveStudent(
  context: ContinuityContext,
  {
    studentId,
    move,
    enrollmentId,
    moveId = "",
  }: {
    studentId: string;
    move: ContinuityMoveInput;
    /** Of the new class, when a preview already chose it. */
    enrollmentId?: string | undefined;
    /** Finds what a class still planned did to the proposals, which has no entry to tell it. */
    moveId?: string;
  },
): Promise<MoveResult> {
  const { database } = context;
  const room = await targetRoom(context, move.target);
  await lockContinuity(context, { studentId, semesterId: room.semester.id });
  const study = await database.pedagogicalProgress.findFirst({
    where: { id: move.sourceProgressId, enrollment: { studentId } },
    select: studySelect,
  });
  if (!study) throw notFound("O estágio atual deste aluno não foi encontrado.");
  const target = await moveTarget(context, { room, study, kind: move.kind });
  const repeated = await alreadyMoved(context, { study, target, move });
  if (repeated) return repeated;
  const effectiveDate = moveDate(context, { target, move });
  if (target.classId === study.enrollment.classId)
    return changeStageHere(context, { study, target, move });
  if (!target.classId) {
    await settleProposals(context, {
      study,
      target,
      kind: move.kind,
      effectiveDate,
      moveId,
      entry: null,
    });
    return result({ entryActionId: null, status: "PLANNED", target, move });
  }
  return changeClass(context, {
    study,
    target: { ...target, classId: target.classId },
    move,
    effectiveDate,
    enrollmentId,
  });
}

function result({
  entryActionId,
  status,
  target,
  move,
}: Pick<MoveResult, "entryActionId" | "status"> & {
  target: Target;
  move: ContinuityMoveInput;
}): MoveResult {
  return {
    entryActionId,
    status,
    className: target.name,
    stage: target.stage.name,
    effectiveDate: move.effectiveDate,
  };
}

/** Sending the same move twice answers the same; another one, made meanwhile, is told apart. */
async function alreadyMoved(
  context: ContinuityContext,
  { study, target, move }: { study: Study; target: Target; move: ContinuityMoveInput },
): Promise<MoveResult | null> {
  const entry = await entryFrom(context, study.enrollment.id);
  if (entry) {
    if (
      entry.enrollment.classId === target.classId &&
      dateOnly(entry.effectiveDate) === move.effectiveDate
    )
      return result({
        entryActionId: entry.id,
        status: entry.status === "SCHEDULED" ? "SCHEDULED" : "MOVED",
        target,
        move,
      });
    throw conflict(
      `A mudança deste aluno para ${entry.enrollment.class.portalClassName} já foi registrada. Desfaça-a antes de escolher outra turma.`,
    );
  }
  if (!study.endDate && !study.enrollment.exitDate) return null;
  if (target.classId === study.enrollment.classId) {
    const following = await context.database.pedagogicalProgress.findFirst({
      where: { enrollmentId: study.enrollment.id, deletedAt: null, endDate: null },
      select: { stageId: true },
    });
    if (following?.stageId === target.stage.id)
      return result({ entryActionId: null, status: "MOVED", target, move });
  }
  throw conflict("A situação deste aluno mudou. Abra de novo para ver a turma atual.");
}

const conflict = (message: string): TRPCError => new TRPCError({ code: "CONFLICT", message });

function moveDate(
  { now }: ContinuityContext,
  { target, move }: { target: Target; move: ContinuityMoveInput },
): Date {
  const date = move.effectiveDate;
  if (date < saoPauloDateOnly(now)) throw badRequest("Escolha a data de hoje ou uma futura.");
  if (date < target.opensOn)
    throw badRequest(
      `A turma ${target.name} começa em ${target.opensOn.split("-").toReversed().join("/")}. Escolha essa data ou uma posterior.`,
    );
  if (date > dateOnly(target.semester.endDate))
    throw badRequest(`Escolha uma data até o fim de ${target.semester.name}.`);
  return new Date(date);
}

/** A personalized class follows each student's stage, so only the stage changes. */
async function changeStageHere(
  context: ContinuityContext,
  { study, target, move }: { study: Study; target: Target; move: ContinuityMoveInput },
): Promise<MoveResult> {
  if (target.scheduleType !== "PERSONALIZED" || move.kind === "TRANSFER")
    throw badRequest("O aluno já está nesta turma. Escolha outra.");
  if (move.effectiveDate !== saoPauloDateOnly(context.now))
    throw badRequest("Na mesma turma, o novo estágio começa hoje.");
  if (dateOnly(study.startDate) > saoPauloDateOnly(context.now))
    throw conflict("O estágio deste aluno já mudou hoje. Abra de novo para conferir.");
  await closeAndOpenProgress({
    database: context.database,
    enrollmentId: study.enrollment.id,
    activeProgressId: study.id,
    nextStageId: target.stage.id,
    now: context.now,
    reason: continuityProgressEnd[move.kind],
  });
  return result({ entryActionId: null, status: "MOVED", target, move });
}

type ClassChange = {
  study: Study;
  target: Target & { classId: string };
  move: ContinuityMoveInput;
  effectiveDate: Date;
  enrollmentId?: string | undefined;
};

async function assertNotLeaving(
  { database }: ContinuityContext,
  enrollmentId: string,
): Promise<void> {
  const leaving = await database.enrollmentAction.count({
    where: {
      enrollmentId,
      status: "SCHEDULED",
      deletedAt: null,
      kind: { in: ["PAUSE", "EXIT"] },
    },
  });
  if (leaving)
    throw badRequest(
      "Este aluno tem uma pausa ou saída programada. Cancele essa programação antes de mudar de turma.",
    );
}

async function openAtTarget(
  { database }: ContinuityContext,
  { study, target, move, effectiveDate, enrollmentId }: ClassChange,
): ReturnType<typeof openEnrollmentAtStage> {
  // The same stage goes on elsewhere, with the plan and the grades it already has.
  const sameAttempt = move.kind === "TRANSFER" && target.stage.id === study.stageId;
  return openEnrollmentAtStage({
    database,
    enrollmentId,
    studentId: study.enrollment.studentId,
    classId: target.classId,
    entryDate: effectiveDate,
    stageId: target.stage.id,
    capacityOverrideReason: undefined,
    contractPending: true,
    ...(sameAttempt ? { stagePlanId: study.stagePlanId, assessmentId: study.assessmentId } : {}),
  });
}

async function changeClass(context: ContinuityContext, change: ClassChange): Promise<MoveResult> {
  const { study, target, move, effectiveDate } = change;
  const { database, staffUser, now } = context;
  const { enrollment } = study;
  const scheduled = move.effectiveDate > saoPauloDateOnly(now);
  const status = scheduled ? "SCHEDULED" : "APPLIED";
  await assertNotLeaving(context, enrollment.id);
  const exit = await database.enrollmentAction.create({
    data: {
      enrollmentId: enrollment.id,
      kind: "EXIT",
      status,
      effectiveDate,
      exitReason: "TRANSFERRED",
      recordedById: staffUser.id,
    },
  });
  if (!scheduled)
    await closeActiveEnrollment({
      database,
      enrollmentId: enrollment.id,
      effectiveDate,
      reason: "TRANSFERRED",
      progressReason: continuityProgressEnd[move.kind],
    });
  const opened = await openAtTarget(context, change);
  const entry = await database.enrollmentAction.create({
    data: {
      enrollmentId: opened.enrollment.id,
      kind: "ENTRY",
      status,
      effectiveDate,
      recordedById: staffUser.id,
      sourceEnrollmentId: enrollment.id,
      justification: await comebackNote({ database, studentId: enrollment.studentId }),
    },
  });
  if (!scheduled) await activateEnrolledStudent(database, enrollment.studentId);
  await settleProposals(context, {
    study,
    target,
    kind: move.kind,
    effectiveDate,
    moveId: entry.id,
    entry: {
      enrollmentId: opened.enrollment.id,
      progressId: opened.progress.id,
      entryActionId: entry.id,
      sourceExitActionId: exit.id,
      scheduled,
    },
  });
  return result({
    entryActionId: entry.id,
    status: scheduled ? "SCHEDULED" : "MOVED",
    target,
    move,
  });
}
