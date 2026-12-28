import type { Prisma } from "@lazuli/db";
import { saoPauloDateOnly, type ContinuityKind } from "@lazuli/domain";
import { dateOnly } from "../semester-organization/data.js";
import type { ContinuityContext, Study } from "./data.js";

/** A change of class already recorded: still to come, or the one that brought the student here. */
export type RecordedMove = {
  entryActionId: string;
  scheduled: boolean;
  kind: ContinuityKind;
  className: string;
  /** The class still to come, as the list of classes keys it. */
  classKey: string | null;
  stageId: string | null;
  stage: string | null;
  effectiveDate: string;
};

const actionSelect = {
  id: true,
  status: true,
  effectiveDate: true,
  sourceEnrollmentId: true,
  enrollment: {
    select: {
      id: true,
      classId: true,
      class: { select: { portalClassName: true } },
      progressRecords: {
        where: { deletedAt: null },
        orderBy: { startDate: "asc" },
        take: 1,
        select: { id: true, stageId: true, stage: { select: { name: true } } },
      },
    },
  },
  semesterEntries: {
    where: { deletedAt: null, publishedAt: { not: null } },
    take: 1,
    select: { mode: true },
  },
  sourceEnrollment: {
    select: {
      class: { select: { portalClassName: true } },
      progressRecords: {
        where: { deletedAt: null },
        orderBy: { startDate: "desc" },
        take: 1,
        select: { endReason: true },
      },
    },
  },
} satisfies Prisma.EnrollmentActionSelect;
export type EntryAction = Prisma.EnrollmentActionGetPayload<{ select: typeof actionSelect }>;

/** The entry that took over from this enrollment, scheduled or already in effect. */
export async function entryFrom(
  { database }: Pick<ContinuityContext, "database">,
  enrollmentId: string,
): Promise<EntryAction | null> {
  return database.enrollmentAction.findFirst({
    where: {
      kind: "ENTRY",
      sourceEnrollmentId: enrollmentId,
      status: { in: ["SCHEDULED", "APPLIED"] },
      deletedAt: null,
      enrollment: { deletedAt: null },
    },
    select: actionSelect,
    orderBy: { createdAt: "desc" },
  });
}

function moveKind(action: EntryAction): ContinuityKind {
  const mode = action.semesterEntries[0]?.mode;
  if (mode === "ADVANCE" || mode === "REPEAT") return mode;
  const ended = action.sourceEnrollment?.progressRecords[0]?.endReason;
  if (ended === "ADVANCED") return "ADVANCE";
  return ended === "COMPLETED" ? "REPEAT" : "TRANSFER";
}

/** The entry that brought the student to this enrollment from another class. */
async function entryInto(
  { database }: ContinuityContext,
  enrollmentId: string,
): Promise<EntryAction | null> {
  return database.enrollmentAction.findFirst({
    where: {
      kind: "ENTRY",
      enrollmentId,
      sourceEnrollmentId: { not: null },
      status: "APPLIED",
      deletedAt: null,
    },
    select: actionSelect,
    orderBy: { createdAt: "desc" },
  });
}

export async function recordedMove(
  context: ContinuityContext,
  study: Study,
): Promise<RecordedMove | null> {
  const today = saoPauloDateOnly(context.now);
  const next = await entryFrom(context, study.enrollment.id);
  if (next)
    return {
      ...moveFacts(next, today),
      className: next.enrollment.class.portalClassName,
      classKey: next.enrollment.classId,
    };
  const arrival = await entryInto(context, study.enrollment.id);
  return (
    arrival && {
      ...moveFacts(arrival, today),
      className: arrival.sourceEnrollment?.class.portalClassName ?? "",
      classKey: null,
    }
  );
}

function moveFacts(
  action: EntryAction,
  today: string,
): Omit<RecordedMove, "className" | "classKey"> {
  const effectiveDate = dateOnly(action.effectiveDate);
  const progress = action.enrollment.progressRecords[0];
  return {
    entryActionId: action.id,
    scheduled: action.status === "SCHEDULED" && effectiveDate > today,
    kind: moveKind(action),
    stageId: progress?.stageId ?? null,
    stage: progress?.stage.name ?? null,
    effectiveDate,
  };
}
