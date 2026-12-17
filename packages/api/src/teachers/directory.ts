import type { Prisma } from "@lazuli/db";
import { timeOnly } from "../class-records/data.js";
import { saoPauloDateOnly, teachingMinutes } from "@lazuli/domain";
import { searchIds } from "../search.js";
import { teacherIdentityWhere } from "./identity.js";
import { currentTeacherClassesWhere } from "./read.js";
import { responsibilitySelect, usualTeacherOn } from "./responsibility.js";

type Database = Prisma.TransactionClient;

type DirectoryClass = {
  id: string;
  name: string;
  scheduleType: Prisma.ClassGetPayload<Record<string, never>>["scheduleType"];
  scheduleSlots: {
    weekday: Prisma.ClassScheduleSlotGetPayload<Record<string, never>>["weekday"];
    startTime: Date;
    endTime: Date;
  }[];
};

export type TeacherDirectoryResult = {
  rows: { id: string; name: string; classes: DirectoryClass[] }[];
  page: number;
  pageSize: number;
  total: number;
  pageCount: number;
};

/**
 * The teachers who teach today, each with the current classes they usually teach and their
 * schedule. Only names, classes and schedule: no registration data and no metric, so every
 * administrative profile reads it (classes and the agenda already show the same facts).
 */
export async function teacherDirectory({
  database,
  input,
  now,
}: {
  database: Database;
  input: { search: string; page: number; pageSize: number };
  now: Date;
}): Promise<TeacherDirectoryResult> {
  const today = new Date(saoPauloDateOnly(now));
  const where: Prisma.UserWhereInput = {
    deletedAt: null,
    AND: [
      teacherIdentityWhere,
      {
        OR: [
          { teacherProfile: null },
          { teacherProfile: { departureDate: null } },
          { teacherProfile: { departureDate: { gt: today } } },
        ],
      },
    ],
    id: (await searchIds(database, { table: "User", query: input.search })) ?? {},
  };
  const total = await database.user.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / input.pageSize));
  const page = Math.min(input.page, pageCount);
  const teachers = await database.user.findMany({
    where,
    select: { id: true, name: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    skip: (page - 1) * input.pageSize,
    take: input.pageSize,
  });
  const classes = await currentClasses(database, {
    teacherIds: teachers.map((teacher) => teacher.id),
    today,
  });
  return {
    rows: teachers.map((teacher) => ({ ...teacher, classes: classes.get(teacher.id) ?? [] })),
    page,
    pageSize: input.pageSize,
    total,
    pageCount,
  };
}

async function currentClasses(
  database: Database,
  { teacherIds, today }: { teacherIds: string[]; today: Date },
): Promise<Map<string, DirectoryClass[]>> {
  const byTeacher = new Map<string, DirectoryClass[]>();
  if (teacherIds.length === 0) return byTeacher;
  const rows = await database.class.findMany({
    where: currentTeacherClassesWhere(teacherIds, today),
    orderBy: [{ portalClassName: "asc" }, { id: "asc" }],
    select: {
      id: true,
      portalClassName: true,
      scheduleType: true,
      scheduleSlots: {
        where: { deletedAt: null },
        select: { weekday: true, startTime: true, endTime: true },
      },
      ...responsibilitySelect,
    },
  });
  for (const row of rows) {
    const teacher = usualTeacherOn(row, today);
    if (!teacher || !teacherIds.includes(teacher.id)) continue;
    const list = byTeacher.get(teacher.id) ?? [];
    list.push({
      id: row.id,
      name: row.portalClassName,
      scheduleType: row.scheduleType,
      scheduleSlots: row.scheduleSlots,
    });
    byTeacher.set(teacher.id, list);
  }
  return byTeacher;
}

export function weeklyTeachingHours(classes: DirectoryClass[]): number {
  const minutesPerHour = 60;
  const minutes = classes
    .flatMap((group) => group.scheduleSlots)
    .reduce(
      (sum, slot) =>
        sum +
        teachingMinutes({
          startTime: timeOnly(slot.startTime),
          endTime: timeOnly(slot.endTime),
        }),
      0,
    );
  return minutes / minutesPerHour;
}
