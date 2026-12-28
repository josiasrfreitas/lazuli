import { withRisk } from "@lazuli/db/placement-risk";
import { Prisma, SemesterPlacementMode } from "@lazuli/db/prisma";
import { continuityPlacementMode, saoPauloDateOnly, type ContinuityKind } from "@lazuli/domain";
import { exitRiskReasonSchema, z } from "@lazuli/validators";
import { dateOnly, placementRevisionData } from "../semester-organization/data.js";
import type { ContinuityContext, Study } from "./data.js";
import type { Target } from "./target.js";

/*
 * The only place where one student's continuity knows the formation proposal. The enrollment, its
 * actions and the contract hold the decision; the proposal mirrors it while the board still reads
 * from there, and everything else in this module works without it.
 */

export const INDIVIDUAL_MOVE = "INDIVIDUAL_MOVE";
const RISK_NOTES = new Set(["RISK", "REVIEW"]);

const id = z.string().uuid().nullable();
const date = z
  .string()
  .datetime()
  .transform((value) => new Date(value))
  .nullable();
/** Everything a move may write on a proposal, so undoing it gives the proposal back. */
const state = z.object({
  planId: id,
  trackId: id,
  stageId: id,
  mode: z.nativeEnum(SemesterPlacementMode),
  sourceEnrollmentId: id,
  sourceProgressId: id,
  effectiveDate: date,
  confirmedAt: date,
  confirmedById: id,
  classClosurePending: z.boolean(),
  finishingDecision: z.string().nullable(),
  continuity: z.string(),
  continuityReason: z.string().nullable(),
  declinedAt: date,
  declinedReason: z.string().nullable(),
  exitReasonCode: exitRiskReasonSchema.nullable(),
  exitLastDay: date,
  exitPending: z.string().nullable(),
  exitSigned: z.boolean().nullable(),
  exitInformedBy: z.string().nullable(),
  publishedAt: date,
  publishedById: id,
  enrollmentId: id,
  entryActionId: id,
  sourceExitActionId: id,
});
const revisionSnapshot = z.object({ moveId: z.string(), previous: state.nullable() });

type Placement = Prisma.SemesterPlacementGetPayload<Prisma.SemesterPlacementDefaultArgs>;
type Changes = Omit<
  Prisma.SemesterPlacementUncheckedUpdateInput,
  "id" | "version" | "semesterId" | "studentId"
>;

/** Neither a refusal nor a requested change survives the class chosen with the student. */
const settled = {
  continuity: "UNDECIDED",
  continuityReason: null,
  classClosurePending: false,
  declinedAt: null,
  declinedReason: null,
  exitReasonCode: null,
  exitLastDay: null,
  exitPending: null,
  exitSigned: null,
  exitInformedBy: null,
} as const;

async function writePlacement(
  context: ContinuityContext,
  { previous, data, moveId }: { previous: Placement; data: Changes; moveId: string },
): Promise<void> {
  const row = await context.database.semesterPlacement.update({
    where: { id: previous.id },
    data: { ...data, version: { increment: 1 } },
  });
  await recordMove(context, { row, moveId, previous });
}

function storedPlacement(row: Placement): Prisma.InputJsonObject {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key,
      value instanceof Date ? value.toISOString() : value,
    ]),
  );
}

async function recordMove(
  context: ContinuityContext,
  { row, moveId, previous }: { row: Placement; moveId: string; previous: Placement | null },
): Promise<void> {
  const [seen] = await withRisk(context.database, [row]);
  const revision = placementRevisionData(context, { row: seen!, action: INDIVIDUAL_MOVE });
  await context.database.semesterPlacementRevision.create({
    data: {
      ...revision,
      snapshot: {
        ...(revision.snapshot as Prisma.InputJsonObject),
        moveId,
        // Dates become text in the stored revision and dates again when it is read back.
        previous: previous && storedPlacement(previous),
      },
    },
  });
}

/** The proposal of this student for that semester, whichever part of the move already fits it. */
async function semesterProposal(
  { database }: ContinuityContext,
  { study, target }: { study: Study; target: Target },
): Promise<Placement | null> {
  const rows = await database.semesterPlacement.findMany({
    where: {
      semesterId: target.semester.id,
      studentId: study.enrollment.studentId,
      deletedAt: null,
      OR: [
        { trackId: target.stage.trackId },
        { sourceProgressId: study.id },
        { enrollmentId: study.enrollment.id },
      ],
    },
  });
  return rows.find((row) => row.trackId === target.stage.trackId) ?? rows[0] ?? null;
}

async function classPlan(context: ContinuityContext, target: Target): Promise<string> {
  if (target.planId) return target.planId;
  const plan = await context.database.semesterClassPlan.create({
    data: {
      semesterId: target.semester.id,
      classId: target.classId,
      sourceClassId: target.previousClassId,
      name: target.name,
      scheduleType: target.scheduleType,
      format: target.format,
      sharedStageId: target.sharedStageId,
      teacherId: target.teacherId,
      slots: target.slots,
      recordedById: context.staffUser.id,
    },
    select: { id: true },
  });
  return plan.id;
}

async function formationBegun(
  { database }: ContinuityContext,
  semesterId: string,
): Promise<boolean> {
  return (
    (await database.semesterClassPlan.count({ where: { semesterId, deletedAt: null } })) > 0 ||
    (await database.semesterPlacement.count({ where: { semesterId, deletedAt: null } })) > 0
  );
}

type Move = {
  study: Study;
  target: Target;
  kind: ContinuityKind;
  effectiveDate: Date;
  moveId: string;
};
/** What the enrollment records say once the class is open; a planned class has none yet. */
type Entry = {
  enrollmentId: string;
  progressId: string;
  entryActionId: string;
  sourceExitActionId: string;
  scheduled: boolean;
};

/**
 * The board and the student's record are one decision. The proposal of the semester receives the
 * class chosen here, and the ones of later semesters continue from the new enrollment.
 */
export async function settleProposals(
  context: ContinuityContext,
  move: Move & { entry: Entry | null },
): Promise<void> {
  const { target, entry } = move;
  const previous = await semesterProposal(context, move);
  // The worker applies a scheduled move through its proposal, so that one always has it.
  if (previous || !entry || entry.scheduled || (await formationBegun(context, target.semester.id)))
    await writeProposal(context, { ...move, previous });
  if (entry) await followNewEnrollment(context, { ...move, entry });
}

async function writeProposal(
  context: ContinuityContext,
  { previous, ...move }: Move & { entry: Entry | null; previous: Placement | null },
): Promise<void> {
  const { study, target, moveId } = move;
  const data = {
    ...settled,
    ...(await proposalData(context, move)),
    confirmedAt: previous?.confirmedAt ?? context.now,
    confirmedById: previous?.confirmedById ?? context.staffUser.id,
  };
  if (previous) {
    await writePlacement(context, { previous, data, moveId });
    return;
  }
  const row = await context.database.semesterPlacement.create({
    data: {
      ...data,
      semesterId: target.semester.id,
      studentId: study.enrollment.studentId,
      recordedById: context.staffUser.id,
    },
  });
  await recordMove(context, { row, moveId, previous: null });
}

async function proposalData(
  context: ContinuityContext,
  { study, target, kind, effectiveDate, entry }: Move & { entry: Entry | null },
): Promise<
  Pick<
    Prisma.SemesterPlacementUncheckedCreateInput,
    | "planId"
    | "stageId"
    | "trackId"
    | "mode"
    | "sourceEnrollmentId"
    | "sourceProgressId"
    | "effectiveDate"
    | "finishingDecision"
    | "publishedAt"
    | "publishedById"
    | "enrollmentId"
    | "entryActionId"
    | "sourceExitActionId"
    | "publishedEvidence"
  >
> {
  return {
    planId: await classPlan(context, target),
    stageId: target.stage.id,
    trackId: target.stage.trackId,
    mode: continuityPlacementMode[kind],
    sourceEnrollmentId: study.enrollment.id,
    sourceProgressId: study.id,
    effectiveDate,
    finishingDecision: target.stage.trackId === study.stage.trackId ? null : "CHANGE_TRACK",
    ...(entry
      ? {
          publishedAt: context.now,
          publishedById: context.staffUser.id,
          enrollmentId: entry.enrollmentId,
          entryActionId: entry.entryActionId,
          sourceExitActionId: entry.sourceExitActionId,
          publishedEvidence: {
            // Decided with the student: the formation rules inform it and do not take it back.
            individualMove: true,
            assessmentId: study.assessmentId,
            stagePlanId: study.stagePlanId,
          },
        }
      : {}),
  };
}

async function followNewEnrollment(
  context: ContinuityContext,
  { study, target, moveId, entry }: Move & { entry: Entry },
): Promise<void> {
  const later = await context.database.semesterPlacement.findMany({
    where: {
      studentId: study.enrollment.studentId,
      sourceEnrollmentId: study.enrollment.id,
      deletedAt: null,
      publishedAt: null,
      semester: { startDate: { gt: target.semester.startDate } },
    },
  });
  for (const previous of later)
    await writePlacement(context, {
      previous,
      moveId,
      data: { sourceEnrollmentId: entry.enrollmentId, sourceProgressId: entry.progressId },
    });
}

/** A renewed contract is the family's answer: the open proposal it covers is confirmed. */
export async function confirmProposals(
  context: ContinuityContext,
  {
    studentId,
    startsOn,
    endsOn,
    moveId = "",
  }: { studentId: string; startsOn: string; endsOn: string; moveId?: string },
): Promise<void> {
  const open = await context.database.semesterPlacement.findMany({
    where: {
      studentId,
      deletedAt: null,
      publishedAt: null,
      confirmedAt: null,
      sourceEnrollmentId: { not: null },
      stageId: { not: null },
      finishingDecision: null,
      semester: {
        deletedAt: null,
        startDate: { lte: new Date(endsOn) },
        endDate: { gte: new Date(startsOn) },
      },
    },
    include: { semester: { select: { startDate: true } } },
    orderBy: { semester: { startDate: "asc" } },
  });
  for (const { semester: _semester, ...previous } of open.slice(0, 1))
    await writePlacement(context, {
      previous,
      moveId,
      data: {
        ...settled,
        confirmedAt: context.now,
        confirmedById: context.staffUser.id,
      },
    });
}

/** Gives back every proposal the move changed, unless someone changed it again since. */
export async function restoreProposals(
  context: ContinuityContext,
  { studentId, moveId, reason }: { studentId: string; moveId: string; reason: string },
): Promise<boolean> {
  const revisions = await context.database.semesterPlacementRevision.findMany({
    where: {
      action: INDIVIDUAL_MOVE,
      placement: { studentId },
      snapshot: { path: ["moveId"], equals: moveId },
    },
    include: { placement: { include: { revisions: { select: { version: true, action: true } } } } },
  });
  for (const revision of revisions) {
    const { revisions: history, ...placement } = revision.placement;
    if (placement.deletedAt) continue;
    const later = history.filter(({ version }) => version > revision.version);
    // A risk told since is a note about the student and changes nothing of the proposal.
    if (later.some(({ action }) => !RISK_NOTES.has(action))) return false;
    if (placement.version !== revision.version + later.length) return false;
    const { previous } = revisionSnapshot.parse(revision.snapshot);
    const row = await context.database.semesterPlacement.update({
      where: { id: placement.id },
      data: {
        ...(previous
          ? { ...previous, publishedEvidence: Prisma.DbNull }
          : { deletedAt: context.now }),
        version: { increment: 1 },
      },
    });
    const [seen] = await withRisk(context.database, [row]);
    await context.database.semesterPlacementRevision.create({
      data: placementRevisionData(context, { row: seen!, action: "WITHDRAWN", reason }),
    });
  }
  return true;
}

const openSelect = {
  id: true,
  mode: true,
  planId: true,
  sourceEnrollmentId: true,
  confirmedAt: true,
  declinedAt: true,
  continuity: true,
  attentionNote: true,
  exitRiskActive: true,
  classClosurePending: true,
  semesterId: true,
  plan: { select: { classId: true, name: true } },
  semester: { select: { name: true } },
} satisfies Prisma.SemesterPlacementSelect;

type PlacementRef = { id: string; semesterId: string };

/** What the team already agreed for the next semester, before any enrollment exists for it. */
export type OpenProposal = {
  choice: {
    semester: string;
    kind: ContinuityKind;
    /** The class chosen, as the key of the list of classes. */
    classKey: string | null;
    className: string | null;
    confirmed: boolean;
    declined: boolean;
    /** Where the formation keeps it, to be looked at and changed. */
    placement: PlacementRef;
  };
  signals: {
    continuity: string;
    staffImpediment: boolean;
    exitRiskActive: boolean;
    classClosurePending: boolean;
  };
};

const proposedKind = {
  ENTRY: "TRANSFER",
  CONTINUE: "TRANSFER",
  ADVANCE: "ADVANCE",
  REPEAT: "REPEAT",
} as const satisfies Record<SemesterPlacementMode, ContinuityKind>;

/** The earliest open proposal of each enrollment. */
export async function openProposals(
  { database, now }: ContinuityContext,
  { studentId, enrollmentIds }: { studentId: string; enrollmentIds: string[] },
): Promise<Map<string, OpenProposal>> {
  const rows = await database.semesterPlacement.findMany({
    where: {
      studentId,
      deletedAt: null,
      publishedAt: null,
      sourceEnrollmentId: { in: enrollmentIds },
      semester: { deletedAt: null, endDate: { gte: new Date(saoPauloDateOnly(now)) } },
    },
    select: openSelect,
    orderBy: [{ semester: { startDate: "desc" } }, { id: "desc" }],
  });
  const seen = await withRisk(database, rows);
  return new Map(
    seen.map((row) => [
      row.sourceEnrollmentId!,
      {
        choice: {
          semester: row.semester.name,
          kind: proposedKind[row.mode],
          classKey: row.plan?.classId ?? row.planId,
          className: row.plan?.name ?? null,
          confirmed: row.confirmedAt !== null,
          declined: row.declinedAt !== null,
          placement: { id: row.id, semesterId: row.semesterId },
        },
        signals: {
          continuity: row.continuity,
          staffImpediment: Boolean(row.attentionNote?.trim()),
          exitRiskActive: row.exitRiskActive,
          classClosurePending: row.classClosurePending,
        },
      },
    ]),
  );
}

export type OpenEntry = {
  className: string;
  stageId: string | null;
  stage: string | null;
  startsOn: string;
  semesterEnd: string;
  placement: PlacementRef | null;
  /** The entry still to come that can be called off here, when no formation published it. */
  entryActionId: string | null;
};

/** Where someone without a class yet was placed to start. */
export async function openEntry(
  { database, now }: ContinuityContext,
  studentId: string,
): Promise<OpenEntry | null> {
  const row = await database.semesterPlacement.findFirst({
    where: {
      studentId,
      mode: "ENTRY",
      deletedAt: null,
      publishedAt: null,
      declinedAt: null,
      planId: { not: null },
      semester: { deletedAt: null, endDate: { gte: new Date(saoPauloDateOnly(now)) } },
    },
    select: {
      id: true,
      semesterId: true,
      stage: { select: { id: true, name: true } },
      plan: { select: { name: true, startsOn: true } },
      semester: { select: { startDate: true, endDate: true } },
    },
    orderBy: [{ semester: { startDate: "asc" } }, { id: "asc" }],
  });
  if (!row?.plan) return null;
  const start = row.plan.startsOn ?? row.semester.startDate;
  return {
    className: row.plan.name,
    stageId: row.stage?.id ?? null,
    stage: row.stage?.name ?? null,
    startsOn: dateOnly(start),
    semesterEnd: dateOnly(row.semester.endDate),
    placement: { id: row.id, semesterId: row.semesterId },
    entryActionId: null,
  };
}
