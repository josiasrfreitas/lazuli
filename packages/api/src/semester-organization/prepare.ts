import { lockRegistrations } from "@lazuli/db/registrations";
import { inheritPlacementRisk } from "@lazuli/db/placement-risk";
import type { Prisma, Period } from "@lazuli/db";
import { readNextActiveStageIds } from "@lazuli/db/formation";
import { saoPauloDateOnly } from "@lazuli/domain";
import {
  lockSemester,
  dateOnly,
  readSlots,
  recordPlacementRevision,
  type OrganizationContext,
} from "./data.js";
import { plannedClassName } from "../classes/portal-name.js";
import { recordActivity } from "../activity/record.js";

const ISO_TIME_START_INDEX = 11;
const ISO_MINUTE_END_INDEX = 16;

type PreparationClass = Prisma.ClassGetPayload<{
  include: {
    scheduleSlots: true;
    teacherAssignments: true;
    enrollments: {
      include: { progressRecords: { include: { stage: true; assessment: true } } };
    };
  };
}>;
type PreparationEnrollment = PreparationClass["enrollments"][number];
type PreparationProgress = PreparationEnrollment["progressRecords"][number];
type ClassPlan = Prisma.SemesterClassPlanGetPayload<Prisma.SemesterClassPlanDefaultArgs>;
type Placement = Prisma.SemesterPlacementGetPayload<Prisma.SemesterPlacementDefaultArgs>;
type Slots = ReturnType<typeof readSlots>;
type PreparationScope = {
  semester: Period;
  source: Period;
  /** The semester's own enrollments: they already study there, so they come in published. */
  current: boolean;
  /** First day of a proposal, which may not be in the past. */
  entryOn: Date;
  /** Whether a class without a counterpart here is copied as a proposal. */
  copyClasses: boolean;
  /** Who was placed before a semester under way looked at the previous one. */
  placed: ReadonlySet<string>;
};
/** The class of the proposal. Without an id the student waits for one. */
type Destination = Pick<ClassPlan, "scheduleType" | "sharedStageId" | "closedAt"> & {
  id: string | null;
};
type Added = { plans: number; students: number };

/**
 * Brings the students of the previous semester, and in a semester under way its own too. Copies only
 * missing records: repeating this command never overwrites the coordinator's edits.
 */
export async function prepareSemester(
  context: OrganizationContext,
  semesterId: string,
): Promise<{ plans: number; students: number }> {
  const semester = await lockSemester(context, semesterId);
  const today = saoPauloDateOnly(context.now);
  const start = dateOnly(semester.startDate);
  const current = start <= today;
  const base = {
    semester,
    entryOn: new Date(current ? today : start),
    copyClasses: true,
    placed: new Set<string>(),
  };
  let plans = 0;
  let students = 0;
  if (current) {
    const own = await prepareFrom(context, { ...base, source: semester, current: true });
    plans += own.plans;
    students += own.students;
  }
  const source =
    dateOnly(semester.endDate) < today ? null : await previousSemester(context, semester);
  if (source) {
    const scope = {
      ...base,
      source,
      current: false,
      ...(current
        ? {
            placed: await placedStudents(context, semesterId),
            // The classes of a semester under way are the ones the team opened.
            copyClasses: (await classPlanCount(context, semesterId)) === 0,
          }
        : {}),
    };
    const arrived = await prepareFrom(context, scope);
    plans += arrived.plans;
    students += arrived.students + (await carryWaitingPlacements(context, scope));
  }
  if (plans || students)
    await recordActivity(context.database, {
      context,
      action: "semesterOrganization.prepare",
      details: {
        subject: { type: "school", name: semester.name },
        description: `${plans} turma(s) e ${students} aluno(s) incorporados. Alterações anteriores preservadas.`,
      },
    });
  return { plans, students };
}

/** The semester the students come from. */
export async function previousSemester(
  context: OrganizationContext,
  semester: Pick<Period, "startDate">,
): Promise<Period | null> {
  return context.database.period.findFirst({
    where: { deletedAt: null, startDate: { lt: semester.startDate } },
    orderBy: { startDate: "desc" },
  });
}

async function placedStudents(
  context: OrganizationContext,
  semesterId: string,
): Promise<Set<string>> {
  const rows = await context.database.semesterPlacement.findMany({
    where: { semesterId, deletedAt: null },
    select: { studentId: true },
  });
  return new Set(rows.map((row) => row.studentId));
}

async function classPlanCount(context: OrganizationContext, semesterId: string): Promise<number> {
  return context.database.semesterClassPlan.count({ where: { semesterId, deletedAt: null } });
}

async function prepareFrom(context: OrganizationContext, scope: PreparationScope): Promise<Added> {
  const classes = await preparationClasses(context, {
    sourceId: scope.source.id,
    today: saoPauloDateOnly(context.now),
  });
  const total = { plans: 0, students: 0 };
  for (const group of classes) {
    const added = await prepareGroup(context, { scope, group });
    total.plans += added.plans;
    total.students += added.students;
  }
  return total;
}

async function preparationClasses(
  context: OrganizationContext,
  { sourceId, today }: { sourceId: string; today: string },
): Promise<PreparationClass[]> {
  return context.database.class.findMany({
    where: { semesterId: sourceId, deletedAt: null, status: "ACTIVE" },
    include: {
      scheduleSlots: { where: { deletedAt: null } },
      teacherAssignments: {
        where: { deletedAt: null, supersededAt: null, effectiveDate: { lte: new Date(today) } },
        orderBy: { effectiveDate: "desc" },
        take: 1,
      },
      enrollments: {
        where: {
          deletedAt: null,
          OR: [{ exitDate: null }, { exitDate: { gt: new Date(today) } }],
          entryDate: { lte: new Date(today) },
          student: { deletedAt: null, status: "ACTIVE" },
        },
        include: {
          progressRecords: {
            where: {
              deletedAt: null,
              startDate: { lte: new Date(today) },
              OR: [{ endDate: null }, { endDate: { gte: new Date(today) } }],
            },
            include: { stage: true, assessment: true },
          },
        },
      },
    },
    orderBy: { portalClassName: "asc" },
  });
}

async function prepareGroup(
  context: OrganizationContext,
  { scope, group }: { scope: PreparationScope; group: PreparationClass },
): Promise<Added> {
  const slots: Slots = group.scheduleSlots.map((slot) => ({
    weekday: slot.weekday,
    startTime: slot.startTime.toISOString().slice(ISO_TIME_START_INDEX, ISO_MINUTE_END_INDEX),
    endTime: slot.endTime.toISOString().slice(ISO_TIME_START_INDEX, ISO_MINUTE_END_INDEX),
  }));
  // A class of the semester itself cannot be shown without a timetable; the previous one's can wait.
  if (scope.current && slots.length === 0) return { plans: 0, students: 0 };
  const { plan, created } = await preparationPlan(context, { scope, group, slots });
  let students = 0;
  for (const enrollment of group.enrollments)
    for (const progress of enrollment.progressRecords)
      if (await prepareProgress(context, { scope, plan, enrollment, progress })) students++;
  return { plans: created ? 1 : 0, students };
}

async function preparationPlan(
  context: OrganizationContext,
  { scope, group, slots }: { scope: PreparationScope; group: PreparationClass; slots: Slots },
): Promise<{ plan: Destination; created: boolean }> {
  const plan = await context.database.semesterClassPlan.findFirst({
    where: {
      semesterId: scope.semester.id,
      deletedAt: null,
      OR: [
        { sourceClassId: group.id },
        { classId: group.id },
        { class: { previousClassId: group.id } },
      ],
    },
  });
  if (plan) return { plan, created: false };
  const fields = await preparationPlanFields(context, { scope, group, slots });
  if (slots.length === 0 || !scope.copyClasses)
    return { plan: { ...fields, id: null, closedAt: null }, created: false };
  const created = await context.database.semesterClassPlan.create({
    data: {
      ...fields,
      semesterId: scope.semester.id,
      sourceClassId: group.id,
      classId: scope.current ? group.id : null,
      name: scope.current
        ? group.portalClassName
        : await plannedClassName(context.database, { ...fields, format: group.format }),
      format: group.format,
      recordedById: context.staffUser.id,
    },
  });
  return { plan: created, created: true };
}

async function preparationPlanFields(
  context: OrganizationContext,
  { scope, group, slots }: { scope: PreparationScope; group: PreparationClass; slots: Slots },
): Promise<Pick<ClassPlan, "scheduleType" | "sharedStageId" | "teacherId"> & { slots: Slots }> {
  const { sharedStageId } = group;
  const successors =
    !scope.current && group.scheduleType !== "PERSONALIZED" && sharedStageId
      ? await readNextActiveStageIds(context.database, [sharedStageId])
      : null;
  return {
    scheduleType: group.scheduleType,
    sharedStageId: successors?.get(sharedStageId ?? "") ?? sharedStageId,
    teacherId: group.teacherAssignments[0]?.teacherId ?? group.teacherId,
    slots,
  };
}

async function prepareProgress(
  context: OrganizationContext,
  {
    scope,
    plan,
    enrollment,
    progress,
  }: {
    scope: PreparationScope;
    plan: Destination;
    enrollment: PreparationEnrollment;
    progress: PreparationProgress;
  },
): Promise<boolean> {
  if (scope.placed.has(enrollment.studentId)) return false;
  const exists = await context.database.semesterPlacement.findFirst({
    where: {
      semesterId: scope.semester.id,
      studentId: enrollment.studentId,
      deletedAt: null,
      // The team may have moved this same course to another track.
      OR: [{ trackId: progress.stage.trackId }, { sourceProgressId: progress.id }],
    },
  });
  if (exists) return false;
  const previous = await previousProgressPlacement(context, { scope, enrollment, progress });
  const trackEnded = await endsTrack(context, { scope, plan, progress });
  await persistPreparedProgress(context, {
    scope,
    plan,
    enrollment,
    progress,
    previous,
    trackEnded,
  });
  return true;
}

/** With no stage left, the team decides what comes next; only a confirmed repeat stays put. */
async function endsTrack(
  context: OrganizationContext,
  {
    scope,
    plan,
    progress,
  }: { scope: PreparationScope; plan: Destination; progress: PreparationProgress },
): Promise<boolean> {
  if (placementMode(scope, { plan, progress }) !== "REPEAT") return false;
  const { assessment, stageId } = progress;
  const repeats = assessment?.decision === "REPEAT" && !!assessment.confirmedAt;
  if (repeats && !assessment.deletedAt) return false;
  const successors = await readNextActiveStageIds(context.database, [stageId]);
  return !successors.get(stageId);
}

async function persistPreparedProgress(
  context: OrganizationContext,
  {
    scope,
    plan,
    enrollment,
    progress,
    previous,
    trackEnded,
  }: {
    scope: PreparationScope;
    plan: Destination;
    enrollment: PreparationEnrollment;
    progress: PreparationProgress;
    previous: Placement | null;
    trackEnded: boolean;
  },
): Promise<void> {
  // The student before the new row, which already leans on the student's own.
  await lockRegistrations(context.database, [enrollment.studentId]);
  const row = await context.database.semesterPlacement.create({
    data: preparedPlacementData(context, {
      scope,
      plan,
      enrollment,
      progress,
      previous,
      trackEnded,
    }),
  });
  if (previous) await inheritRisk(context, { previous, id: row.id });
  await recordPlacementRevision(context, { id: row.id, action: "INHERITED" });
}

const inheritRisk = (
  { database }: OrganizationContext,
  { previous, id }: { previous: Placement; id: string },
): Promise<void> =>
  inheritPlacementRisk(database, { from: previous.id, to: id, studentId: previous.studentId });

function preparedPlacementData(
  context: OrganizationContext,
  {
    scope,
    plan,
    enrollment,
    progress,
    previous,
    trackEnded,
  }: {
    scope: PreparationScope;
    plan: Destination;
    enrollment: PreparationEnrollment;
    progress: PreparationProgress;
    previous: Placement | null;
    trackEnded: boolean;
  },
): Prisma.SemesterPlacementUncheckedCreateInput {
  return {
    semesterId: scope.semester.id,
    ...inheritedPlacementState(previous, plan),
    studentId: enrollment.studentId,
    trackId: progress.stage.trackId,
    stageId:
      !scope.current && plan.scheduleType !== "PERSONALIZED"
        ? plan.sharedStageId
        : progress.stageId,
    sourceProgressId: progress.id,
    sourceEnrollmentId: enrollment.id,
    mode: placementMode(scope, { plan, progress }),
    effectiveDate: scope.current ? enrollment.entryDate : scope.entryOn,
    recordedById: context.staffUser.id,
    ...(trackEnded ? { planId: null, stageId: null, mode: "ADVANCE" as const } : {}),
    ...(scope.current
      ? {
          publishedAt: context.now,
          publishedById: context.staffUser.id,
          enrollmentId: enrollment.id,
        }
      : {}),
  };
}

function inheritedPlacementState(
  previous: Placement | null,
  plan: Destination,
): Pick<
  Prisma.SemesterPlacementUncheckedCreateInput,
  | "planId"
  | "continuity"
  | "continuityReason"
  | "classClosurePending"
  | "attentionNote"
  | "exitRiskActive"
  | "declinedAt"
  | "declinedReason"
> {
  return {
    ...inheritedContinuity(previous, plan),
    classClosurePending: closurePending(previous, plan),
    attentionNote: previous?.attentionNote ?? null,
    exitRiskActive: previous?.exitRiskActive ?? false,
    declinedAt: previous?.declinedAt ?? null,
    declinedReason: previous?.declinedReason ?? null,
  };
}

function closurePending(previous: Placement | null, plan: Destination): boolean {
  return Boolean(
    plan.closedAt || (previous?.classClosurePending && previous.continuity === "CHANGE"),
  );
}

function placementMode(
  scope: PreparationScope,
  { plan, progress }: { plan: Destination; progress: PreparationProgress },
): "CONTINUE" | "ADVANCE" | "REPEAT" {
  if (scope.current || plan.scheduleType === "PERSONALIZED") return "CONTINUE";
  return plan.sharedStageId === progress.stageId ? "REPEAT" : "ADVANCE";
}

function inheritedContinuity(
  previous: Placement | null,
  plan: Destination,
): Pick<
  Prisma.SemesterPlacementUncheckedCreateInput,
  "planId" | "continuity" | "continuityReason"
> {
  if (plan.closedAt)
    return {
      planId: null,
      continuity: previous?.continuity ?? "UNDECIDED",
      continuityReason: previous?.continuityReason ?? null,
    };
  if (!previous || previous.continuity === "STAY")
    return { planId: plan.id, continuity: "UNDECIDED", continuityReason: null };
  return {
    planId: previous.continuity === "CHANGE" ? null : plan.id,
    continuity: previous.continuity,
    continuityReason: previous.continuityReason,
  };
}

async function previousProgressPlacement(
  context: OrganizationContext,
  {
    scope,
    enrollment,
    progress,
  }: {
    scope: PreparationScope;
    enrollment: PreparationEnrollment;
    progress: PreparationProgress;
  },
): Promise<Placement | null> {
  if (scope.current) return null;
  return context.database.semesterPlacement.findFirst({
    where: {
      semesterId: scope.source.id,
      studentId: enrollment.studentId,
      trackId: progress.stage.trackId,
      deletedAt: null,
    },
  });
}

async function carryWaitingPlacements(
  context: OrganizationContext,
  scope: PreparationScope,
): Promise<number> {
  const waiting = await context.database.semesterPlacement.findMany({
    where: {
      semesterId: scope.source.id,
      deletedAt: null,
      declinedAt: null,
      publishedAt: null,
      OR: [{ sourceEnrollmentId: { not: null } }, { mode: "ENTRY", planId: null }],
    },
  });
  let students = 0;
  for (const previous of waiting)
    if (await carryWaitingPlacement(context, { scope, previous })) students++;
  return students;
}

async function carryWaitingPlacement(
  context: OrganizationContext,
  { scope, previous }: { scope: PreparationScope; previous: Placement },
): Promise<boolean> {
  if (scope.placed.has(previous.studentId)) return false;
  const existing = await context.database.semesterPlacement.findFirst({
    where: {
      semesterId: scope.semester.id,
      studentId: previous.studentId,
      trackId: previous.trackId,
      deletedAt: null,
    },
  });
  if (existing) return false;
  const row = await context.database.semesterPlacement.create({
    data: {
      semesterId: scope.semester.id,
      studentId: previous.studentId,
      trackId: previous.trackId,
      stageId: previous.stageId,
      sourceProgressId: previous.sourceProgressId,
      sourceEnrollmentId: previous.sourceEnrollmentId,
      mode: previous.mode,
      notes: previous.notes,
      attentionNote: previous.attentionNote,
      exitRiskActive: previous.exitRiskActive,
      classClosurePending: previous.classClosurePending,
      effectiveDate: scope.entryOn,
      continuity: previous.continuity === "STAY" ? "UNDECIDED" : previous.continuity,
      continuityReason: previous.continuity === "STAY" ? null : previous.continuityReason,
      recordedById: context.staffUser.id,
    },
  });
  await inheritRisk(context, { previous, id: row.id });
  await recordPlacementRevision(context, { id: row.id, action: "CARRIED_FORWARD" });
  return true;
}
