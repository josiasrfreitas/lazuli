import type { Prisma } from "@lazuli/db";
import { responsibleTeacherId } from "@lazuli/domain";
import { dateToTimeString } from "../classes/time.js";
import { meetingKey, meetingsBetween, type TeacherMeeting } from "../teachers/schedule.js";
import { dateOnly } from "./candidates.js";

const visitInclude = {
  assessment: {
    select: {
      fileName: true,
      contentType: true,
      byteLength: true,
      uploadedAt: true,
      stageId: true,
      correctedAt: true,
      notes: true,
      uploadedBy: { select: { name: true } },
      correctedBy: { select: { name: true } },
      correctedFile: {
        select: { fileName: true, uploadedAt: true, uploadedBy: { select: { name: true } } },
      },
      stage: { select: { name: true } },
    },
  },
  teacher: { select: { name: true } },
  class: { select: { portalClassName: true } },
} satisfies Prisma.EntryVisitInclude;
type VisitRow = Prisma.EntryVisitGetPayload<{ include: typeof visitInclude }>;
export type CandidateVisit = Omit<VisitRow, "startTime" | "endTime"> & {
  startTime: string;
  endTime: string;
  teacherName: string | null | undefined;
  needsReschedule: boolean;
};
export const activeVisit = { deletedAt: null } as const;
export async function candidateVisits(
  database: Prisma.TransactionClient,
  {
    id,
    now,
  }: {
    id: string;
    now: Date;
  },
): Promise<CandidateVisit[]> {
  const rows = await database.entryVisit.findMany({
    where: { candidateId: id, ...activeVisit },
    include: visitInclude,
    orderBy: [{ date: "desc" }, { startTime: "desc" }],
  });
  const resolve = await visitMeetings(database, rows, now);
  return rows.map((row) => ({ ...row, ...resolve(row) }));
}

type VisitTiming = Pick<
  VisitRow,
  | "kind"
  | "status"
  | "date"
  | "classId"
  | "scheduleSlotId"
  | "classSessionId"
  | "startTime"
  | "endTime"
  | "teacherId"
> &
  Partial<Pick<VisitRow, "teacher">>;
type ResolvedVisit = Pick<
  CandidateVisit,
  "startTime" | "endTime" | "teacherId" | "teacherName" | "needsReschedule"
>;

export async function visitMeetings(
  database: Prisma.TransactionClient,
  rows: VisitTiming[],
  now: Date,
): Promise<(row: VisitTiming) => ResolvedVisit> {
  const trials = rows.filter((row) => row.kind === "TRIAL" && row.status === "SCHEDULED");
  const dates = trials.map((row) => dateOnly(row.date)).toSorted();
  const classIds = [...new Set(trials.flatMap((row) => row.classId ?? []))];
  const projected =
    dates.length > 0
      ? await meetingsBetween({ database, from: dates[0]!, through: dates.at(-1)!, now, classIds })
      : [];
  const meetings = new Map(projected.map((meeting) => [meetingKey(meeting), meeting]));
  return (row) => visitSummary(row, meetings);
}

function visitSummary(row: VisitTiming, meetings: Map<string, TeacherMeeting>): ResolvedVisit {
  const scheduled = row.kind === "TRIAL" && row.status === "SCHEDULED";
  const meeting =
    scheduled && row.classId
      ? meetings.get(
          meetingKey({
            classId: row.classId,
            slotId: row.scheduleSlotId,
            sessionId: row.classSessionId,
            date: dateOnly(row.date),
          }),
        )
      : undefined;
  const teacherId = meeting ? responsibleTeacherId(meeting) : row.teacherId;
  return {
    teacherId,
    startTime: meeting?.startTime ?? dateToTimeString(row.startTime),
    endTime: meeting?.endTime ?? dateToTimeString(row.endTime),
    teacherName: meeting
      ? (meeting.substituteTeacherName ?? meeting.usualTeacherName)
      : row.teacher?.name,
    needsReschedule: scheduled && (!meeting || meeting.cancelled || !teacherId),
  };
}
