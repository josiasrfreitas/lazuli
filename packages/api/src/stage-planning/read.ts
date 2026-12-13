import { reachesAll, reachesOwnOnly } from "../trpc/rbac.js";
import { readActivityContexts, type ActivityContext } from "../teaching-programs/labels.js";
import { previewProgramSchedule, type ProgramPreview } from "./program-schedule.js";
import { programActivityKind } from "./program-activity.js";
import type { Prisma } from "@lazuli/db";
import type {
  PlanningClassContext,
  PlanningDetail,
  PlanningRevision,
  PreviewItem,
} from "./types.js";
import type { RevisionPage } from "../class-records/types.js";
import { timeOnly } from "../class-records/data.js";
import type { StagePlanTarget } from "@lazuli/validators";
import { stagePlanSnapshotSchema } from "@lazuli/validators";
import {
  saoPauloDateOnly,
  sessionEndInstant,
  scheduleProgram,
  recordedActivities,
} from "@lazuli/domain";
import { responsibilitySelect, usualTeacherOn } from "../teachers/responsibility.js";
import {
  loadPlanningScope,
  loadPlan,
  planSnapshot,
  stageSelect,
  dateOnly,
  type PlanningContext,
  type PlanningScope,
  type Plan,
} from "./data.js";
import { planningRecords } from "./records.js";
const UPCOMING_DATES = 6;
const HISTORY_PAGE_SIZE = 25;
const contextSelect = {
  ...responsibilitySelect,
  id: true,
  portalClassName: true,
  scheduleType: true,
  semester: { select: { name: true } },
  substitutions: { select: { id: true } },
  enrollments: {
    select: {
      exitDate: true,
      student: { select: { id: true, fullName: true } },
      progressRecords: {
        select: { id: true, stage: { select: stageSelect }, startDate: true, endDate: true },
      },
    },
  },
} satisfies Prisma.ClassSelect;
type ContextRow = Prisma.ClassGetPayload<{ select: typeof contextSelect }>;
export async function planningContexts(
  context: PlanningContext,
  classId?: string,
): Promise<PlanningClassContext[]> {
  const today = new Date(saoPauloDateOnly(context.now));
  const rows = await loadContextRows(context, classId);
  return rows
    .filter(
      (row) =>
        reachesAll(context.staffUser) ||
        usualTeacherOn(row, today)?.id === context.staffUser.id ||
        row.substitutions.length > 0,
    )
    .map((row) => contextItem(row, today));
}
async function loadContextRows(context: PlanningContext, classId?: string): Promise<ContextRow[]> {
  const today = new Date(saoPauloDateOnly(context.now));
  const teacher = reachesOwnOnly(context.staffUser);
  return context.database.class.findMany({
    where: {
      ...(classId ? { id: classId } : {}),
      deletedAt: null,
      ...(teacher ? { status: "ACTIVE" as const } : {}),
    },
    orderBy: [{ semester: { startDate: "desc" } }, { portalClassName: "asc" }],
    select: {
      ...contextSelect,
      substitutions: {
        ...contextSelect.substitutions,
        where: {
          teacherId: context.staffUser.id,
          date: { gte: today },
          revokedAt: null,
          deletedAt: null,
        },
      },
      enrollments: {
        where: {
          deletedAt: null,
          ...(teacher ? { OR: [{ exitDate: null }, { exitDate: { gt: today } }] } : {}),
          student: { deletedAt: null },
        },
        select: {
          ...contextSelect.enrollments.select,
          progressRecords: {
            ...contextSelect.enrollments.select.progressRecords,
            where: { deletedAt: null },
            orderBy: { startDate: "asc" },
          },
        },
      },
    },
  });
}
function contextItem(row: ContextRow, today: Date): PlanningClassContext {
  const students = row.enrollments
    .flatMap((enrollment) =>
      enrollment.progressRecords.map((progress) => ({
        progressId: progress.id,
        studentId: enrollment.student.id,
        name: enrollment.student.fullName,
        stage: progress.stage.name,
        startOn: dateOnly(progress.startDate),
        historical: Boolean(
          (progress.endDate && progress.endDate <= today) ||
          (enrollment.exitDate && enrollment.exitDate <= today),
        ),
      })),
    )
    .toSorted(
      (left, right) =>
        Number(left.historical) - Number(right.historical) ||
        left.name.localeCompare(right.name, "pt-BR") ||
        right.startOn.localeCompare(left.startOn),
    );
  return {
    id: row.id,
    name: row.portalClassName,
    scheduleType: row.scheduleType,
    semester: row.semester.name,
    students: row.scheduleType === "PERSONALIZED" ? students : [],
  };
}
const ISO_DATE_LENGTH = 10;
const MILLISECONDS_PER_MINUTE = 60_000;
export async function readPlanning(
  context: PlanningContext,
  target: StagePlanTarget,
): Promise<PlanningDetail> {
  const scope = await loadPlanningScope(context, target);
  const plan = await loadPlan(context, scope);
  const startOn = plan
    ? dateOnly(plan.plannedStartOn)
    : (scope.progressStartOn ?? scope.classStartOn);
  const preview = plan ? null : await unscheduledPreview(context, { scope, startOn });
  const labels = await readActivityContexts(context.database, planningActivityIds(plan, preview));
  const calendar = await planningCalendar(context, { scope, startOn, hasPlan: Boolean(plan) });
  const records = plan ? await planningRecords(context, { scope, plan }) : [];
  const snapshot = planningSnapshot(plan, labels);
  const previewSnapshot = planningPreview({ preview, startOn, labels });
  const items = snapshot?.items ?? previewSnapshot?.items ?? [];
  return {
    scope,
    preview: previewSnapshot,
    plan: snapshot,
    records,
    projection: projectItems(records, { items, sessions: calendar.availableSessions }),
    ...calendar,
  };
}

async function unscheduledPreview(
  context: PlanningContext,
  { scope, startOn }: { scope: PlanningScope; startOn: string },
): Promise<ProgramPreview | null> {
  const candidate = await previewProgramSchedule(context, { scope, startOn, plan: null });
  return candidate?.missingMinutes ? candidate : null;
}

function activitySequence(item: PreviewItem): number {
  return item.curriculum?.sequence ?? 0;
}

function projectItems(
  records: PlanningDetail["records"],
  {
    items,
    sessions,
  }: {
    items: PreviewItem[];
    sessions: PlanningDetail["availableSessions"];
  },
): PlanningDetail["projection"] {
  const completed = new Set(
    records.flatMap((record) =>
      recordedActivities(record.content)
        .filter((item) => item.status === "COMPLETED")
        .map((item) => item.id),
    ),
  );
  const pending = items
    .filter((item) => !completed.has(item.id))
    .toSorted((left, right) => activitySequence(left) - activitySequence(right));
  const projected = pending.some((item) => !item.curriculum)
    ? { scheduled: [] }
    : scheduleProgram(
        pending.map((item) => ({
          id: item.id,
          durationMinutes: item.curriculum!.durationMinutes,
        })),
        sessions,
      );
  return pending.map((item) => {
    const encounter = projected.scheduled.find((row) => row.activity.id === item.id);
    return {
      itemId: item.id,
      date: encounter?.date ?? null,
      sessionId: encounter?.sessionId ?? null,
    };
  });
}
function planningPreview({
  preview,
  startOn,
  labels,
}: {
  preview: ProgramPreview | null;
  startOn: string;
  labels: Map<string, ActivityContext>;
}): PlanningDetail["preview"] {
  return preview
    ? {
        plannedStartOn: startOn,
        items: preview.activities.map((activity) => ({
          id: `preview:${activity.id}`,
          programActivityId: activity.id,
          plannedOn:
            preview.rows
              .find((row) => row.programActivityId === activity.id)
              ?.plannedOn.toISOString()
              .slice(0, ISO_DATE_LENGTH) ?? null,
          title: labels.get(activity.id)?.title ?? activity.title,
          kind: programActivityKind(activity.kind),
          reference: null,
          pageFrom: activity.pageStart,
          pageTo: activity.pageEnd,
          curriculum: labels.get(activity.id) ?? null,
        })),
      }
    : null;
}
function planningSnapshot(
  plan: Plan | null,
  labels: Map<string, ActivityContext>,
): PlanningDetail["plan"] {
  const snapshot = plan ? planSnapshot(plan) : null;
  return plan && snapshot
    ? {
        ...snapshot,
        id: plan.id,
        version: plan.version,
        updatedAt: plan.updatedAt,
        items: snapshot.items.map((item) => {
          const curriculum = item.programActivityId
            ? (labels.get(item.programActivityId) ?? null)
            : null;
          return {
            ...item,
            title: curriculum?.bookTitle === item.title ? curriculum.title : item.title,
            curriculum,
          };
        }),
      }
    : null;
}
async function planningCalendar(
  context: PlanningContext,
  { scope, startOn, hasPlan }: { scope: PlanningScope; startOn: string; hasPlan: boolean },
): Promise<Pick<PlanningDetail, "calendar" | "upcoming" | "availableSessions">> {
  const [sessions, closures, complements] = await Promise.all([
    context.database.classSession.findMany({
      where: {
        classId: scope.class.id,
        deletedAt: null,
        status: "SCHEDULED",
        date: { gte: new Date(startOn) },
        OR: [
          { date: { lte: new Date(scope.semester.endOn) } },
          { appointmentSeriesId: { not: null } },
        ],
      },
      select: {
        id: true,
        date: true,
        startTime: true,
        endTime: true,
        classRecord: { select: { id: true } },
      },
      orderBy: [{ date: "asc" }, { startTime: "asc" }],
    }),
    context.database.schoolClosedDay.findMany({
      where: {
        deletedAt: null,
        date: { gte: new Date(scope.semester.startOn) },
      },
      select: { date: true },
    }),
    scope.student && scope.progressId
      ? context.database.pedagogicalAppointment.findMany({
          where: {
            studentId: scope.student.id,
            enrollment: { progressRecords: { some: { id: scope.progressId } } },
            date: { gte: new Date(startOn) },
            purpose: "PPT_COMPLEMENT",
            status: "SCHEDULED",
            deletedAt: null,
            targetClassSessionId: null,
          },
          select: { id: true, date: true, startTime: true, endTime: true },
        })
      : [],
  ]);
  return summarizePlanningCalendar(context.now, {
    sessions,
    closures,
    complements,
    scope,
    hasPlan,
  });
}

type DatedSession = { id: string; date: Date; startTime: Date; endTime: Date };
type PlanningCalendar = Pick<PlanningDetail, "calendar" | "upcoming" | "availableSessions">;

function remainingSessionMinutes(session: DatedSession, now: Date): number {
  return Math.max(
    0,
    Math.min(
      (session.endTime.getTime() - session.startTime.getTime()) / MILLISECONDS_PER_MINUTE,
      (sessionEndInstant(session).getTime() - now.getTime()) / MILLISECONDS_PER_MINUTE,
    ),
  );
}

function summarizePlanningCalendar(
  now: Date,
  {
    sessions,
    closures,
    complements,
    scope,
    hasPlan,
  }: {
    sessions: (DatedSession & { classRecord: { id: string } | null })[];
    closures: { date: Date }[];
    complements: DatedSession[];
    scope: PlanningScope;
    hasPlan: boolean;
  },
): PlanningCalendar {
  const closed = new Set(closures.map((day) => dateOnly(day.date)));
  const eligible = [
    ...sessions.filter((session) => !closed.has(dateOnly(session.date))),
    ...complements.map((row) => ({ ...row, classRecord: null })),
  ].toSorted(
    (left, right) =>
      left.date.getTime() - right.date.getTime() ||
      left.startTime.getTime() - right.startTime.getTime(),
  );
  const future = eligible.filter((session) => sessionEndInstant(session) > now);
  const availableSessions = future.map((session) => ({
    startTime: timeOnly(session.startTime),
    endTime: timeOnly(session.endTime),
    id: session.id,
    date: dateOnly(session.date),
    minutes: remainingSessionMinutes(session, now),
  }));
  const last = eligible.at(-1);
  return {
    availableSessions,
    calendar: {
      endOn: last ? dateOnly(last.date) : scope.semester.endOn,
      availableMinutes: availableSessions.reduce((sum, session) => sum + session.minutes, 0),
      remainingSessions: future.length,
      unrecordedSessions: scope.student
        ? 0
        : eligible.filter(
            (session) => sessionEndInstant(session) <= now && (!hasPlan || !session.classRecord),
          ).length,
    },
    upcoming: future.slice(0, UPCOMING_DATES).map((session) => ({
      id: session.id,
      date: dateOnly(session.date),
      time: timeOnly(session.startTime),
    })),
  };
}
export async function planningHistory(
  context: PlanningContext,
  target: StagePlanTarget & { cursor?: number | undefined },
): Promise<RevisionPage<PlanningRevision>> {
  const scope = await loadPlanningScope(context, target);
  const plan = await loadPlan(context, scope);
  if (!plan) return { items: [], nextCursor: undefined };
  const rows = await context.database.stagePlanRevision.findMany({
    where: { planId: plan.id, ...(target.cursor ? { version: { lt: target.cursor } } : {}) },
    include: { recordedBy: { select: { name: true } } },
    orderBy: { version: "desc" },
    take: HISTORY_PAGE_SIZE + 1,
  });
  const items = rows.slice(0, HISTORY_PAGE_SIZE).map((row) => ({
    id: row.id,
    version: row.version,
    reason: row.reason,
    createdAt: row.createdAt,
    recordedBy: row.recordedBy.name,
    snapshot: stagePlanSnapshotSchema.parse(row.snapshot),
  }));
  return { items, nextCursor: rows.length > HISTORY_PAGE_SIZE ? items.at(-1)?.version : undefined };
}

function planningActivityIds(plan: Plan | null, preview: ProgramPreview | null): string[] {
  return (
    plan?.items.flatMap((item) => (item.programActivityId ? [item.programActivityId] : [])) ??
    preview?.activities.map((item) => item.id) ??
    []
  );
}
