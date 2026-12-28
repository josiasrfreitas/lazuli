import type { Prisma } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";
import type { OrganizationContext } from "../semester-organization/data.js";

export type ContinuityContext = OrganizationContext;

const stageSelect = {
  id: true,
  name: true,
  internalCode: true,
  trackId: true,
  status: true,
  deletedAt: true,
} as const;

export const classSelect = {
  id: true,
  portalClassName: true,
  previousClassId: true,
  scheduleType: true,
  format: true,
  capacity: true,
  status: true,
  startDate: true,
  sharedStageId: true,
  teacherId: true,
  teacher: { select: { id: true, name: true } },
  teacherAssignments: {
    where: { deletedAt: null, supersededAt: null },
    orderBy: { effectiveDate: "desc" },
    take: 1,
    select: { teacher: { select: { id: true, name: true } } },
  },
  sharedStage: { select: stageSelect },
  semester: { select: { id: true, name: true, startDate: true, endDate: true } },
  scheduleSlots: {
    where: { deletedAt: null },
    select: { weekday: true, startTime: true, endTime: true },
  },
} satisfies Prisma.ClassSelect;
export type ClassRow = Prisma.ClassGetPayload<{ select: typeof classSelect }>;

export const studySelect = {
  id: true,
  startDate: true,
  endDate: true,
  stageId: true,
  stagePlanId: true,
  assessmentId: true,
  stage: { select: stageSelect },
  assessment: { select: { decision: true, confirmedAt: true, deletedAt: true } },
  enrollment: {
    select: {
      id: true,
      studentId: true,
      entryDate: true,
      exitDate: true,
      classId: true,
      class: { select: classSelect },
    },
  },
} satisfies Prisma.PedagogicalProgressSelect;
/** One stage under way in one class: what a student continues from. */
export type Study = Prisma.PedagogicalProgressGetPayload<{ select: typeof studySelect }>;

/** What the student studies today, oldest first. Entries still to come do not count. */
export async function currentStudies(
  { database, now }: ContinuityContext,
  studentId: string,
): Promise<Study[]> {
  const today = new Date(saoPauloDateOnly(now));
  return database.pedagogicalProgress.findMany({
    where: {
      deletedAt: null,
      endDate: null,
      enrollment: { studentId, deletedAt: null, exitDate: null, entryDate: { lte: today } },
    },
    select: studySelect,
    orderBy: [{ enrollment: { entryDate: "asc" } }, { id: "asc" }],
  });
}

const ISO_TIME_START_INDEX = 11;
const ISO_MINUTE_END_INDEX = 16;
const time = (value: Date): string =>
  value.toISOString().slice(ISO_TIME_START_INDEX, ISO_MINUTE_END_INDEX);

type Slot = Pick<ClassRow["scheduleSlots"][number], "weekday"> & {
  startTime: string;
  endTime: string;
};
export function classSlots(row: Pick<ClassRow, "scheduleSlots">): Slot[] {
  return row.scheduleSlots.map((slot) => ({
    weekday: slot.weekday,
    startTime: time(slot.startTime),
    endTime: time(slot.endTime),
  }));
}

export function classTeacher(row: ClassRow): { id: string; name: string } {
  return row.teacherAssignments[0]?.teacher ?? row.teacher;
}
