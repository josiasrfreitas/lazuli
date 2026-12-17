import { saoPauloDateOnly, weekdayOf } from "@lazuli/domain";
import type { Prisma } from "@lazuli/db";
import { responsibilitySelect } from "./responsibility.js";
import { loadTeacherIdentities } from "./identity-data.js";

export const classSelect = {
  ...responsibilitySelect,
  id: true,
  status: true,
  internalCode: true,
  portalClassName: true,
  scheduleType: true,
  format: true,
  startDate: true,
  sharedStage: { select: { name: true } },
  semester: { select: { startDate: true, endDate: true } },
  scheduleSlots: {
    where: { deletedAt: null },
    select: { id: true, weekday: true, startTime: true, endTime: true },
  },
} satisfies Prisma.ClassSelect;
const sessionSelect = {
  responsibilityFrozenAt: true,
  usualTeacherId: true,
  usualTeacher: { select: { id: true, name: true } },
  id: true,
  classId: true,
  scheduleSlotId: true,
  date: true,
  startTime: true,
  endTime: true,
  status: true,
  deletedAt: true,
  attendanceConfirmedAt: true,
  attendanceLastCommittedAt: true,
  _count: { select: { attendanceRows: true } },
} satisfies Prisma.ClassSessionSelect;
const substitutionSelect = {
  id: true,
  revokedAt: true,
  coverageResolvedAt: true,
  classId: true,
  scheduleSlotId: true,
  classSessionId: true,
  date: true,
  teacherId: true,
  teacher: { select: { name: true, teacherProfile: { select: { departureDate: true } } } },
} satisfies Prisma.ClassSubstitutionSelect;
export type ScheduleClass = Prisma.ClassGetPayload<{ select: typeof classSelect }>;
export type ScheduleSession = Prisma.ClassSessionGetPayload<{ select: typeof sessionSelect }>;
export type ScheduleSubstitution = Prisma.ClassSubstitutionGetPayload<{
  select: typeof substitutionSelect;
}>;
export type ScheduleData = {
  classes: ScheduleClass[];
  closedDays: { date: Date }[];
  sessions: ScheduleSession[];
  substitutions: ScheduleSubstitution[];
};
type ScheduleRange = { gte: Date; lte: Date };
type LoadedScheduleData = {
  classes: Array<
    Omit<ScheduleClass, "teacher" | "teacherAssignments"> & {
      teacherAssignments: Array<Omit<ScheduleClass["teacherAssignments"][number], "teacher">>;
    }
  >;
  closedDays: ScheduleData["closedDays"];
  sessions: Array<Omit<ScheduleSession, "usualTeacher">>;
  substitutions: Array<Omit<ScheduleSubstitution, "teacher">>;
};
const ISO_DATE_LENGTH = 10;
function scheduleClassWhere(range: ScheduleRange): Prisma.ClassWhereInput {
  return {
    deletedAt: null,
    // A day preview cannot produce a meeting without a matching slot or stored session.
    ...(range.gte.getTime() === range.lte.getTime()
      ? {
          AND: [
            {
              OR: [
                {
                  scheduleSlots: {
                    some: {
                      deletedAt: null,
                      weekday: weekdayOf(range.gte.toISOString().slice(0, ISO_DATE_LENGTH)),
                    },
                  },
                },
                { sessions: { some: { date: range } } },
              ],
            },
          ],
        }
      : {}),
    OR: [
      { semester: { startDate: { lte: range.lte }, endDate: { gte: range.gte } } },
      { sessions: { some: { date: range } } },
    ],
  };
}
async function hydrateScheduleTeachers(
  database: Prisma.TransactionClient,
  { classes, closedDays, sessions, substitutions }: LoadedScheduleData,
): Promise<ScheduleData> {
  const teachers = await loadTeacherIdentities(database, [
    ...classes.flatMap((row) => [
      row.teacherId,
      ...row.teacherAssignments.map((item) => item.teacherId),
    ]),
    ...sessions.map((row) => row.usualTeacherId),
    ...substitutions.map((row) => row.teacherId),
  ]);
  return {
    classes: classes.map((row) => ({
      ...row,
      teacher: teachers.get(row.teacherId)!,
      teacherAssignments: row.teacherAssignments.map((assignment) => ({
        ...assignment,
        teacher: teachers.get(assignment.teacherId)!,
      })),
    })),
    closedDays,
    sessions: sessions.map((row) => ({
      ...row,
      usualTeacher: row.usualTeacherId ? teachers.get(row.usualTeacherId)! : null,
    })),
    substitutions: substitutions.map((row) => ({ ...row, teacher: teachers.get(row.teacherId)! })),
  };
}
export type ScheduleBudget = { take: number; check: (count: number) => void };
const DAY_MILLISECONDS = 86_400_000;
type SlotContext = { range: ScheduleRange; now: Date };
export function* weeklySlots(
  classRow: LoadedScheduleData["classes"][number],
  input: SlotContext,
): Generator<{ date: string; slot: ScheduleClass["scheduleSlots"][number] }> {
  const start = Math.max(
    input.range.gte.getTime(),
    (classRow.startDate ?? classRow.semester.startDate).getTime(),
  );
  const end = Math.min(input.range.lte.getTime(), classRow.semester.endDate.getTime());
  for (let day = start; day <= end; day += DAY_MILLISECONDS) {
    const date = new Date(day).toISOString().slice(0, ISO_DATE_LENGTH);
    if (classRow.status === "ARCHIVED" && date >= saoPauloDateOnly(input.now)) continue;
    for (const slot of classRow.scheduleSlots) {
      if (slot.weekday === weekdayOf(date)) yield { date, slot };
    }
  }
}
// Select substitutions by session or exact slot/date pairs, including projected slots.
function substitutionScope(
  { classes, sessions }: Pick<LoadedScheduleData, "classes" | "sessions">,
  input: SlotContext,
): Prisma.ClassSubstitutionWhereInput {
  const dates = new Map<string, Date[]>();
  const add = (slot: string, date: Date): void => {
    const days = dates.get(slot) ?? [];
    days.push(date);
    dates.set(slot, days);
  };
  for (const row of sessions) if (row.scheduleSlotId) add(row.scheduleSlotId, row.date);
  for (const group of classes)
    for (const { date, slot } of weeklySlots(group, input)) add(slot.id, new Date(date));
  return {
    OR: [
      {
        classSessionId: { in: sessions.filter((row) => !row.scheduleSlotId).map((row) => row.id) },
      },
      ...[...dates].map(([scheduleSlotId, days]) => ({ scheduleSlotId, date: { in: days } })),
    ],
  };
}
export async function loadScheduleData(
  database: Prisma.TransactionClient,
  {
    range,
    classIds,
    budget,
    now = new Date(),
  }: {
    now?: Date;
    range: ScheduleRange;
    classIds?: string[] | undefined;
    budget?: ScheduleBudget | undefined;
  },
): Promise<ScheduleData> {
  const scope = classIds ? { classId: { in: classIds } } : {};
  const cap: { take?: number } = budget ? { take: budget.take } : {};
  const loadSubstitutions = (
    selection: Prisma.ClassSubstitutionWhereInput,
  ): Promise<LoadedScheduleData["substitutions"]> =>
    database.classSubstitution.findMany({
      ...cap,
      where: { date: range, ...scope, ...selection },
      orderBy: [{ recordedAt: "asc" }, { id: "asc" }],
      select: { ...substitutionSelect, teacher: false },
    });
  const [classes, closedDays, sessions, unbounded] = await Promise.all([
    database.class.findMany({
      ...cap,
      where: { ...scheduleClassWhere(range), ...(classIds && { id: { in: classIds } }) },
      select: {
        ...classSelect,
        teacher: false,
        teacherAssignments: {
          ...responsibilitySelect.teacherAssignments,
          select: { id: true, effectiveDate: true, teacherId: true },
        },
      },
    }),
    database.schoolClosedDay.findMany({
      ...cap,
      where: { deletedAt: null, date: range },
      select: { date: true },
    }),
    database.classSession.findMany({
      ...cap,
      where: { date: range, ...scope },
      select: { ...sessionSelect, usualTeacher: false },
    }),
    budget ? undefined : loadSubstitutions({}),
  ]);
  for (const rows of [classes, closedDays, sessions]) budget?.check(rows.length);
  const substitutions =
    unbounded ??
    (await loadSubstitutions(substitutionScope({ classes, sessions }, { range, now })));
  budget?.check(substitutions.length);
  return hydrateScheduleTeachers(database, { classes, closedDays, sessions, substitutions });
}
