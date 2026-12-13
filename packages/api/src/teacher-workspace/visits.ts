import { reachesOwnOnly } from "../trpc/rbac.js";
import { responsibleTeacherId, sessionEndInstant } from "@lazuli/domain";
import type { RecordContext } from "../class-records/data.js";
import { dateOnly, timeOnly } from "../class-records/data.js";
import { notFound } from "../trpc/errors.js";
import { meetingsBetween, meetingKey } from "../teachers/schedule.js";
import type { Prisma } from "@lazuli/db";

const visitInclude = {
  candidate: { select: { id: true, fullName: true, status: true, studentId: true } },
  assessment: {
    select: {
      fileName: true,
      stageId: true,
      notes: true,
      correctedAt: true,
      uploadedAt: true,
      stage: { select: { name: true } },
      correctedFile: {
        select: { fileName: true, uploadedAt: true, uploadedBy: { select: { name: true } } },
      },
    },
  },
} as const satisfies Prisma.EntryVisitInclude;
type VisitRow = Prisma.EntryVisitGetPayload<{ include: typeof visitInclude }>;
type AssignedVisit = {
  id: string;
  candidate: { id: string; fullName: string };
  kind: VisitRow["kind"];
  status: VisitRow["status"];
  date: string;
  startTime: string;
  endTime: string;
  format: VisitRow["format"];
  notes: VisitRow["notes"];
  assessment: VisitRow["assessment"];
  canRecord: boolean;
};

export async function assignedVisit(context: RecordContext, id: string): Promise<AssignedVisit> {
  const visit = await context.database.entryVisit.findFirst({
    where: { id, deletedAt: null, candidate: { deletedAt: null } },
    include: visitInclude,
  });
  if (!visit) throw notFound("Encontro não encontrado.");
  const teacherId = await visitTeacherId(context, { visit });
  if (reachesOwnOnly(context.staffUser) && teacherId !== context.staffUser.id)
    throw notFound("Encontro não encontrado entre suas atribuições.");
  return presentVisit(visit, context.now);
}
function presentVisit(visit: VisitRow, now: Date): AssignedVisit {
  return {
    id: visit.id,
    candidate: { id: visit.candidate.id, fullName: visit.candidate.fullName },
    kind: visit.kind,
    status: visit.status,
    date: dateOnly(visit.date),
    startTime: timeOnly(visit.startTime),
    endTime: timeOnly(visit.endTime),
    format: visit.format,
    notes: visit.notes,
    assessment: visit.assessment,
    canRecord: canRecordVisit(visit, now),
  };
}

function canRecordVisit(visit: VisitRow, now: Date): boolean {
  return Boolean(
    visit.status !== "CANCELLED" &&
    (visit.candidate.status === "WAITING" ||
      (visit.kind === "PLACEMENT" &&
        visit.candidate.status === "ENROLLED" &&
        visit.candidate.studentId &&
        !visit.assessment?.stageId)) &&
    sessionEndInstant({ date: visit.date, endTime: visit.startTime }) <= now,
  );
}

async function visitTeacherId(
  context: RecordContext,
  {
    visit,
    dates = new Map(),
    classesByDate,
  }: {
    visit: VisitRow;
    dates?: Map<string, ReturnType<typeof meetingsBetween>>;
    classesByDate?: Map<string, string[]>;
  },
): Promise<string | null> {
  let teacherId = visit.teacherId;
  if (visit.kind === "TRIAL" && visit.status === "SCHEDULED") {
    const { classId } = visit;
    if (!classId) return null;
    const date = dateOnly(visit.date);
    const loading =
      dates.get(date) ??
      meetingsBetween({
        database: context.database,
        from: date,
        through: date,
        now: context.now,
        classIds: classesByDate?.get(date) ?? [classId],
      });
    dates.set(date, loading);
    const meetings = await loading;
    const target = meetings.find(
      (row) =>
        meetingKey(row) ===
        meetingKey({
          classId,
          slotId: visit.scheduleSlotId,
          sessionId: visit.classSessionId,
          date: dateOnly(visit.date),
        }),
    );
    teacherId = target && !target.cancelled ? responsibleTeacherId(target) : null;
  }
  return teacherId;
}

function possibleTrialAssignments(teacherId: string): Prisma.EntryVisitWhereInput {
  // This is a candidate filter. Projection still determines the teacher on the visit date.
  return {
    kind: "TRIAL",
    status: "SCHEDULED",
    class: {
      OR: [
        { teacherId },
        { teacherAssignments: { some: { teacherId, deletedAt: null, supersededAt: null } } },
        { substitutions: { some: { teacherId, revokedAt: null } } },
        {
          sessions: { some: { usualTeacherId: teacherId, responsibilityFrozenAt: { not: null } } },
        },
      ],
    },
  };
}

function scheduledTrialClasses(rows: VisitRow[]): Map<string, string[]> {
  const classesByDate = new Map<string, string[]>();
  for (const visit of rows) {
    if (visit.kind !== "TRIAL" || visit.status !== "SCHEDULED" || !visit.classId) continue;
    const day = dateOnly(visit.date);
    const classes = classesByDate.get(day) ?? [];
    if (!classes.includes(visit.classId)) classes.push(visit.classId);
    classesByDate.set(day, classes);
  }
  return classesByDate;
}

export async function assignedVisits(
  context: RecordContext,
  pendingThrough?: string,
): Promise<AssignedVisit[]> {
  const rows = await context.database.entryVisit.findMany({
    where: {
      OR: [{ teacherId: context.staffUser.id }, possibleTrialAssignments(context.staffUser.id)],
      deletedAt: null,
      candidate: { deletedAt: null },
      ...(pendingThrough
        ? {
            date: { lte: new Date(pendingThrough) },
            AND: {
              OR: [
                { status: "SCHEDULED" },
                { kind: "PLACEMENT", status: "ATTENDED", assessment: { stageId: null } },
              ],
            },
          }
        : {}),
    },
    include: visitInclude,
    orderBy: [{ date: "desc" }, { startTime: "desc" }, { id: "asc" }],
  });
  const dates = new Map<string, ReturnType<typeof meetingsBetween>>();
  const classesByDate = scheduledTrialClasses(rows);
  const owned = await Promise.all(
    rows.map(async (row) =>
      (await visitTeacherId(context, { visit: row, dates, classesByDate })) === context.staffUser.id
        ? presentVisit(row, context.now)
        : null,
    ),
  );
  return owned.filter((row) => row !== null);
}
