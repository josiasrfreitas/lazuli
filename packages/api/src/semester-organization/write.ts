import type { SemesterPlanInput, SemesterPlacementInput } from "@lazuli/validators";
import { classScheduleSlotsInputSchema } from "@lazuli/validators";
import { followsOwnClass, formationTeachingDay, saoPauloDateOnly } from "@lazuli/domain";
import { plannedClassName } from "../classes/portal-name.js";
import { recordActivity } from "../activity/record.js";
import { lockStudentEnrollment } from "../enrollment/data.js";
import { loadActiveStage, assertTeacherIsActive } from "../classes/guards.js";
import { badRequest, notFound } from "../trpc/errors.js";
import { lockCandidate } from "../admissions/candidates.js";
import type { Prisma } from "@lazuli/db";
import {
  readSlots,
  lockSemester,
  assertVersion,
  recordPlacementRevision,
  type OrganizationContext,
} from "./data.js";
import { endedPlacements } from "./membership.js";

const ISO_DATE_LENGTH = 10;

export async function saveClassPlan(
  context: OrganizationContext,
  input: SemesterPlanInput,
): Promise<{ id: string }> {
  await lockSemester(context, input.semesterId);
  const previous = await validatePlanInput(context, input);
  const data = {
    name: await plannedClassName(context.database, input),
    scheduleType: input.scheduleType,
    format: input.format,
    teacherId: input.teacherId,
    sharedStageId: input.sharedStageId,
    slots: input.slots,
    recordedById: context.staffUser.id,
  };
  const plan = previous
    ? await context.database.semesterClassPlan.update({
        where: { id: previous.id },
        data: { ...data, version: { increment: 1 } },
      })
    : await context.database.semesterClassPlan.create({
        data: { ...data, semesterId: input.semesterId },
      });
  await linkPlanLeads(context, { input, planId: plan.id });
  await recordActivity(context.database, {
    context,
    action: "semesterOrganization.savePlan",
    details: {
      subject: { type: "school", name: plan.name },
      description: previous
        ? "Organização da turma revisada."
        : "Turma incluída na organização do semestre.",
    },
  });
  return { id: plan.id };
}

type ClassPlan = Prisma.SemesterClassPlanGetPayload<Prisma.SemesterClassPlanDefaultArgs>;

async function validatePlanInput(
  context: OrganizationContext,
  input: SemesterPlanInput,
): Promise<ClassPlan | null> {
  if (input.teacherId)
    await assertTeacherIsActive({ database: context.database, teacherId: input.teacherId });
  if (input.sharedStageId)
    await loadActiveStage({ database: context.database, stageId: input.sharedStageId });
  const previous = input.id
    ? await context.database.semesterClassPlan.findFirst({
        where: { id: input.id, semesterId: input.semesterId },
      })
    : null;
  if (input.id && !previous) throw notFound("Turma planejada não encontrada.");
  assertVersion(previous?.version ?? 0, input.version);
  if (previous?.classId)
    throw badRequest(
      "Esta turma já foi publicada. Use a operação da turma para alterar o docente.",
    );
  assertPlanSchedule(input, previous);
  return previous;
}

function assertPlanSchedule(input: SemesterPlanInput, previous: ClassPlan | null): void {
  const scheduleKey = (slots: typeof input.slots): string =>
    slots
      .map((slot) => `${slot.weekday}:${slot.startTime}:${slot.endTime}`)
      .toSorted()
      .join("|");
  if (!previous || scheduleKey(readSlots(previous.slots)) !== scheduleKey(input.slots)) {
    if (input.slots.some((slot) => !formationTeachingDay(slot)))
      throw badRequest("Escolha um horário de segunda a sexta ou no sábado até meio-dia.");
    const schedule = classScheduleSlotsInputSchema.safeParse(input.slots);
    if (!schedule.success) throw badRequest(schedule.error.issues[0]!.message);
  }
}

export async function linkPlanLeads(
  context: OrganizationContext,
  {
    input,
    planId,
  }: {
    input: Pick<SemesterPlanInput, "leadIds" | "scheduleType" | "format" | "sharedStageId">;
    planId: string;
  },
): Promise<void> {
  for (const id of [...new Set(input.leadIds ?? [])].toSorted()) {
    await lockCandidate(context.database, id);
    const lead = await context.database.admissionCandidate.findFirst({
      where: { id, status: "WAITING", deletedAt: null, allocationPendingAt: { not: null } },
    });
    if (!lead) throw badRequest("Um dos leads já saiu da fila. Atualize a organização.");
    if (input.scheduleType !== "PERSONALIZED" && lead.stageId !== input.sharedStageId)
      throw badRequest(`${lead.fullName}: escolha uma turma do estágio indicado.`);
    if (
      (lead.scheduleType && lead.scheduleType !== input.scheduleType) ||
      (lead.format && lead.format !== input.format)
    )
      throw badRequest(
        `${lead.fullName}: a modalidade ou o formato não atende ao interesse registrado.`,
      );
    await context.database.admissionCandidate.update({
      where: { id },
      data: { allocationPlanId: planId },
    });
  }
}

export async function savePlacement(
  context: OrganizationContext,
  input: SemesterPlacementInput,
): Promise<{ id: string }> {
  const semester = await lockSemester(context, input.semesterId);
  const effectiveDate = placementEffectiveDate(context, { input, semester });
  await lockStudentEnrollment(context.database, input.studentId);
  const { student, previous, reentry, source, trackId, plan } = await placementRelations(
    context,
    input,
  );
  const data = placementWriteData(context, {
    input,
    effectiveDate,
    trackId,
    source,
    previous,
    plan,
  });
  const row = previous
    ? await context.database.semesterPlacement.update({
        where: { id: previous.id },
        data: { ...data, ...(reentry ? freshStart : {}), version: { increment: 1 } },
      })
    : await context.database.semesterPlacement.create({ data });
  await recordPlacementRevision(context, {
    id: row.id,
    action: previous ? "REVISED" : "PROPOSED",
    ...(reentry ? { reason: "Nova entrada depois do fim da matrícula anterior." } : {}),
  });
  await recordActivity(context.database, {
    context,
    action: "semesterOrganization.savePlacement",
    details: {
      subject: { type: "student", id: student.id, name: student.fullName },
      description: "Proposta de alocação registrada.",
    },
  });
  return { id: row.id };
}

/** What belonged to the enrollment that ended. The revisions and the case events keep it. */
const freshStart = {
  publishedAt: null,
  publishedById: null,
  enrollmentId: null,
  entryActionId: null,
  sourceExitActionId: null,
  confirmedAt: null,
  confirmedById: null,
  finishingDecision: null,
  continuity: "UNDECIDED",
  continuityReason: null,
  exitRiskActive: false,
} as const;

function placementWriteData(
  context: OrganizationContext,
  {
    input,
    effectiveDate,
    trackId,
    source,
    previous,
    plan,
  }: {
    input: SemesterPlacementInput;
    effectiveDate: string;
    trackId: string;
    source: SourceProgress | null;
    previous: Placement | null;
    plan: Destination | null;
  },
): Prisma.SemesterPlacementUncheckedCreateInput {
  return {
    semesterId: input.semesterId,
    studentId: input.studentId,
    planId: input.planId,
    ...(input.planId ? { classClosurePending: false } : {}),
    stageId: input.stageId,
    trackId,
    sourceEnrollmentId: source?.enrollmentId ?? null,
    sourceProgressId: source?.id ?? null,
    mode: input.mode,
    effectiveDate: new Date(effectiveDate),
    ...(clearsChangeRequest(previous, { plan, planId: input.planId, source })
      ? { continuity: "UNDECIDED" as const, continuityReason: null }
      : {}),
    notes: input.notes || null,
    recordedById: context.staffUser.id,
  };
}

function clearsChangeRequest(
  previous: Placement | null,
  {
    plan,
    planId,
    source,
  }: {
    plan: Destination | null;
    planId: SemesterPlacementInput["planId"];
    source: SourceProgress | null;
  },
): boolean {
  return (
    previous?.continuity === "CHANGE" &&
    planId !== previous.planId &&
    plan !== null &&
    !followsOwnClass(source?.enrollment.classId ?? null, plan)
  );
}

type Placement = Prisma.SemesterPlacementGetPayload<Prisma.SemesterPlacementDefaultArgs>;
type Student = Prisma.StudentGetPayload<Prisma.StudentDefaultArgs>;
type SourceProgress = Prisma.PedagogicalProgressGetPayload<{
  include: { stage: true; enrollment: { select: { classId: true } } };
}>;
type Destination = NonNullable<Parameters<typeof followsOwnClass>[1]>;
type Period = Prisma.PeriodGetPayload<Prisma.PeriodDefaultArgs>;

function placementEffectiveDate(
  context: OrganizationContext,
  { input, semester }: { input: SemesterPlacementInput; semester: Period },
): string {
  const effectiveDate =
    input.effectiveDate ??
    [semester.startDate.toISOString().slice(0, ISO_DATE_LENGTH), saoPauloDateOnly(context.now)]
      .toSorted()
      .at(-1)!;
  if (
    effectiveDate < semester.startDate.toISOString().slice(0, ISO_DATE_LENGTH) ||
    effectiveDate > semester.endDate.toISOString().slice(0, ISO_DATE_LENGTH) ||
    effectiveDate < saoPauloDateOnly(context.now)
  )
    throw badRequest("Escolha uma vigência de hoje em diante, dentro do semestre.");
  return effectiveDate;
}

async function placementRelations(
  context: OrganizationContext,
  input: SemesterPlacementInput,
): Promise<{
  student: Student;
  plan: Destination | null;
  previous: Placement | null;
  /** The proposal was published and that enrollment is over: this starts it again. */
  reentry: boolean;
  source: SourceProgress | null;
  trackId: string;
}> {
  const student = await context.database.student.findUnique({ where: { id: input.studentId } });
  if (!student) throw notFound("Aluno não encontrado.");
  const requested = await requestedPlacement(context, input);
  const ended = await endedPlacements(context, input);
  if (requested?.publishedAt && !ended.has(requested.id))
    throw badRequest("Desfaça a publicação antes de revisar a proposta.");
  const plan = await placementPlan(context, input);
  const { source, trackId } = await placementSource(context, input);
  const previous = requested ?? (await endedOnTrack(context, { ended, trackId }));
  const sourceEnrollmentId = source?.enrollmentId ?? null;
  await assertNoDuplicatePlacement(context, { input, previous, trackId, sourceEnrollmentId });
  const reentry = previous !== null && ended.has(previous.id);
  return { student, previous, reentry, source, trackId, plan };
}

async function requestedPlacement(
  context: OrganizationContext,
  input: SemesterPlacementInput,
): Promise<Placement | null> {
  const requested = input.id
    ? await context.database.semesterPlacement.findFirst({
        where: { id: input.id, semesterId: input.semesterId, studentId: input.studentId },
      })
    : null;
  if (input.id && !requested) throw notFound("Proposta não encontrada.");
  assertVersion(requested?.version ?? 0, input.version);
  return requested;
}

/** The same record goes on, so the semester keeps one history for this student and track. */
async function endedOnTrack(
  context: OrganizationContext,
  { ended, trackId }: { ended: Set<string>; trackId: string },
): Promise<Placement | null> {
  if (ended.size === 0) return null;
  return context.database.semesterPlacement.findFirst({
    where: { id: { in: [...ended] }, trackId, deletedAt: null },
  });
}

async function placementPlan(
  context: OrganizationContext,
  input: SemesterPlacementInput,
): Promise<Destination | null> {
  if (!input.planId) return null;
  const plan = await context.database.semesterClassPlan.findFirst({
    where: { id: input.planId, semesterId: input.semesterId, deletedAt: null, closedAt: null },
    select: { classId: true, sourceClassId: true, class: { select: { previousClassId: true } } },
  });
  if (!plan) throw badRequest("Escolha uma turma deste semestre.");
  return { ...plan, previousClassId: plan.class?.previousClassId ?? null };
}

async function assertNoDuplicatePlacement(
  context: OrganizationContext,
  {
    input,
    previous,
    trackId,
    sourceEnrollmentId,
  }: {
    input: SemesterPlacementInput;
    previous: Placement | null;
    trackId: string;
    sourceEnrollmentId: string | null;
  },
): Promise<void> {
  const duplicate = await context.database.semesterPlacement.findFirst({
    where: {
      semesterId: input.semesterId,
      studentId: input.studentId,
      trackId,
      deletedAt: null,
      ...(previous ? { id: { not: previous.id } } : {}),
    },
  });
  if (duplicate)
    throw badRequest(
      "Este aluno já tem uma proposta nesta trilha e semestre. Revise a proposta existente.",
    );
  if (!previous) await assertNotEntered(context, { input, trackId, sourceEnrollmentId });
}

/** The class may have been chosen on the student page: a proposal could never be published. */
async function assertNotEntered(
  context: OrganizationContext,
  {
    input,
    trackId,
    sourceEnrollmentId,
  }: { input: SemesterPlacementInput; trackId: string; sourceEnrollmentId: string | null },
): Promise<void> {
  const entered = await context.database.enrollment.findFirst({
    where: {
      studentId: input.studentId,
      // The one it starts from may be of this same semester.
      ...(sourceEnrollmentId && { id: { not: sourceEnrollmentId } }),
      deletedAt: null,
      exitDate: null,
      class: { semesterId: input.semesterId },
      progressRecords: {
        some: { deletedAt: null, endDate: null, stage: { trackId } },
      },
      actions: {
        none: { status: "SCHEDULED", kind: { in: ["PAUSE", "EXIT"] } },
      },
    },
    select: { class: { select: { portalClassName: true } } },
  });
  if (entered)
    throw badRequest(
      `Este aluno já está na turma ${entered.class.portalClassName} neste semestre. Para trocar, abra a matrícula na ficha do aluno.`,
    );
}

async function placementSource(
  context: OrganizationContext,
  input: SemesterPlacementInput,
): Promise<{ source: SourceProgress | null; trackId: string }> {
  const source = input.sourceProgressId
    ? await context.database.pedagogicalProgress.findFirst({
        where: {
          id: input.sourceProgressId,
          enrollment: { studentId: input.studentId, deletedAt: null },
        },
        include: { stage: true, enrollment: { select: { classId: true } } },
      })
    : null;
  assertPlacementSource(input, source);
  const stage = input.stageId
    ? await loadActiveStage({ database: context.database, stageId: input.stageId })
    : null;
  const trackId = stage?.trackId ?? source?.stage.trackId;
  if (!trackId) throw badRequest("Defina o estágio indicado para este aluno.");
  return { source, trackId };
}

function assertPlacementSource(input: SemesterPlacementInput, source: SourceProgress | null): void {
  if (input.sourceProgressId && !source)
    throw badRequest("Percurso de origem não encontrado para este aluno.");
  if (input.mode !== "ENTRY" && !source) throw badRequest("Selecione o percurso de origem.");
  if (input.mode === "ENTRY" && source)
    throw badRequest("Entrada nova não deve ter um percurso de origem.");
}
