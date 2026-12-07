import { teacherAppointmentHours } from "./appointment-hours.js";
import { teacherMonthlyHours, type MonthlyHours } from "./monthly-hours.js";
import { searchIds } from "../search.js";
import { teacherIdentityWhere } from "./identity.js";
import type { Prisma } from "@lazuli/db";
import { responsibleTeacherId, saoPauloDateOnly } from "@lazuli/domain";
import type { teacherListInputSchema, z } from "@lazuli/validators";
import { notFound } from "../trpc/errors.js";
import { responsibilitySelect, usualTeacherOn } from "./responsibility.js";
import { meetingsBetween, type TeacherMeeting } from "./schedule.js";
import {
  independentAppointments,
  appointmentNeedsTeacher,
  type IndependentAppointment,
} from "./independent-appointments.js";
const ISO_DATE_LENGTH = 10;
type ReadTeacherResult = Prisma.UserGetPayload<{ select: typeof teacherSelect }>;
type ListTeachersResult = {
  rows: Array<
    ReadTeacherResult & {
      classCount: number;
      monthlyHours: MonthlyHours;
      appointmentHours: MonthlyHours;
    }
  >;
  page: number;
  pageSize: number;
  pageCount: number;
  total: number;
  today: string;
};
type TeacherOptionsResult = { id: string; name: string }[];
type UncoveredMeetingsResult = {
  rows: Array<
    | (TeacherMeeting & { id: string; kind: "CLASS" })
    | (IndependentAppointment & { kind: "APPOINTMENT" })
  >;
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
};
type TeacherClassesResult = {
  rows: {
    studentCount: number;
    semester: { name: string };
    status: Prisma.ClassGetPayload<Record<string, never>>["status"];
    id: string;
    internalCode: string;
    scheduleType: Prisma.ClassGetPayload<Record<string, never>>["scheduleType"];
    format: Prisma.ClassGetPayload<Record<string, never>>["format"];
    portalClassName: string;
    sharedStage: { track: { name: string }; name: string } | null;
    scheduleSlots: {
      weekday: Prisma.ClassScheduleSlotGetPayload<Record<string, never>>["weekday"];
      startTime: Date;
      endTime: Date;
    }[];
  }[];
  page: number;
  pageSize: number;
  total: number;
  pageCount: number;
};

type Database = Prisma.TransactionClient;
export const teacherSelect = {
  id: true,
  name: true,
  email: true,
  isEnabled: true,
  role: true,
  employeeProfile: true,
  teacherProfile: {
    select: {
      deletedAt: true,
      departureDate: true,
      weeklyHours: true,
      notes: true,
      vacationStart: true,
      vacationEnd: true,
    },
  },
} satisfies Prisma.UserSelect;

export async function readTeacher(database: Database, id: string): Promise<ReadTeacherResult> {
  const teacher = await database.user.findFirst({
    where: { id, AND: [teacherIdentityWhere], deletedAt: null },
    select: teacherSelect,
  });
  if (!teacher) throw notFound("Docente não encontrado.");
  return teacher;
}

export async function listTeachers({
  database,
  input,
  now,
}: ListTeachersInput): Promise<ListTeachersResult> {
  const today = new Date(saoPauloDateOnly(now));
  const where = teacherListWhere(input, today);
  where.id = (await searchIds(database, { table: "User", query: input.search })) ?? {};
  const total = await database.user.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / input.pageSize));
  const page = Math.min(input.page, pageCount);
  const rows = await database.user.findMany({
    where,
    select: teacherSelect,
    orderBy: [{ name: "asc" }, { id: "asc" }],
    skip: (page - 1) * input.pageSize,
    take: input.pageSize,
  });
  const classCounts = await currentClassCounts({
    database,
    teacherIds: rows.map((row) => row.id),
    today,
  });
  const monthlyHours = await teacherMonthlyHours(database, {
    teacherIds: rows.map((row) => row.id),
    now,
  });
  const appointmentHours = await teacherAppointmentHours(database, {
    teacherIds: rows.map((row) => row.id),
    now,
  });
  return {
    rows: rows.map((row) => ({
      ...row,
      classCount: classCounts.get(row.id) ?? 0,
      appointmentHours: appointmentHours.get(row.id) ?? { plannedMinutes: 0, completedMinutes: 0 },
      monthlyHours: monthlyHours.get(row.id) ?? { plannedMinutes: 0, completedMinutes: 0 },
    })),
    page,
    pageSize: input.pageSize,
    pageCount,
    total,
    today: saoPauloDateOnly(now),
  };
}

async function currentClassCounts({
  database,
  teacherIds,
  today,
}: CurrentClassCountsInput): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (teacherIds.length === 0) return counts;
  const classes = await database.class.findMany({
    where: currentTeacherClassesWhere(teacherIds, today),
    select: responsibilitySelect,
  });
  for (const row of classes) {
    const teacher = usualTeacherOn(row, today);
    if (teacher && teacherIds.includes(teacher.id)) {
      counts.set(teacher.id, (counts.get(teacher.id) ?? 0) + 1);
    }
  }
  return counts;
}

export async function teacherOptions({
  database,
  date,
  search,
}: TeacherOptionsInput): Promise<TeacherOptionsResult> {
  return database.user.findMany({
    where: {
      AND: [teacherIdentityWhere],
      deletedAt: null,
      id: (await searchIds(database, { table: "User", query: search })) ?? {},
      OR: [
        { teacherProfile: null },
        { teacherProfile: { departureDate: null } },
        { teacherProfile: { departureDate: { gt: new Date(date) } } },
      ],
    },
    select: { id: true, name: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: 30,
  });
}

export async function uncoveredMeetings({
  database,
  input,
  now,
}: UncoveredMeetingsInput): Promise<UncoveredMeetingsResult> {
  const from = saoPauloDateOnly(now);
  const end = await database.period.findFirst({
    where: { deletedAt: null, endDate: { gte: new Date(from) } },
    orderBy: { endDate: "desc" },
    select: { endDate: true },
  });
  const meetings = end
    ? await meetingsBetween({
        database,
        from,
        through: end.endDate.toISOString().slice(0, ISO_DATE_LENGTH),
        now,
      })
    : [];
  const appointments = await independentAppointments(database, { from });
  const rows: UncoveredMeetingsResult["rows"] = [
    ...meetings
      .filter((row) => responsibleTeacherId(row) === null)
      .map((row) => ({
        ...row,
        kind: "CLASS" as const,
        id: `${row.classId}:${row.slotId ?? row.sessionId}:${row.date}`,
      })),
    ...appointments
      .filter((appointment) => appointmentNeedsTeacher(appointment))
      .map((row) => ({ ...row, kind: "APPOINTMENT" as const })),
  ];
  rows.sort(
    (left, right) =>
      left.date.localeCompare(right.date) ||
      left.startTime.localeCompare(right.startTime) ||
      left.id.localeCompare(right.id),
  );
  const total = rows.length;
  const pageCount = Math.max(1, Math.ceil(total / input.pageSize));
  const page = Math.min(input.page, pageCount);
  return {
    rows: rows.slice((page - 1) * input.pageSize, page * input.pageSize),
    total,
    page,
    pageSize: input.pageSize,
    pageCount,
  };
}

export async function teacherClasses({
  database,
  input,
  now,
}: TeacherClassesInput): Promise<TeacherClassesResult> {
  await readTeacher(database, input.id);
  const today = new Date(saoPauloDateOnly(now));
  const where: Prisma.ClassWhereInput = {
    deletedAt: null,
    OR: [{ teacherId: input.id }, { teacherAssignments: { some: { teacherId: input.id } } }],
  };
  const total = await database.class.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / input.pageSize));
  const page = Math.min(input.page, pageCount);
  const rows = await database.class.findMany({
    where,
    skip: (page - 1) * input.pageSize,
    take: input.pageSize,
    orderBy: [{ year: "desc" }, { internalCode: "asc" }],
    select: {
      ...teacherClassSelect,
      _count: { select: { enrollments: { where: currentEnrollmentWhere(today) } } },
    },
  });
  return {
    rows: rows.map(({ _count, ...row }) => ({ ...row, studentCount: _count.enrollments })),
    page,
    pageSize: input.pageSize,
    total,
    pageCount,
  };
}

/** Count distinct current students of the teacher's usual classes, as of the school date. */
export async function teacherCurrentCohort({
  database,
  teacherId,
  now,
}: TeacherCohortInput): Promise<{
  currentClasses: Array<
    Pick<TeacherClassesResult["rows"][number], "id" | "scheduleType"> & { name: string }
  >;
  studentCount: number;
}> {
  const today = new Date(saoPauloDateOnly(now));
  const classes = await database.class.findMany({
    where: currentTeacherClassesWhere([teacherId], today),
    orderBy: [{ portalClassName: "asc" }, { id: "asc" }],
    select: {
      id: true,
      portalClassName: true,
      scheduleType: true,
      ...responsibilitySelect,
      enrollments: {
        where: { ...currentEnrollmentWhere(today), student: { deletedAt: null } },
        select: { studentId: true },
      },
    },
  });
  const current = classes.filter((row) => usualTeacherOn(row, today)?.id === teacherId);
  return {
    currentClasses: current.map((row) => ({
      id: row.id,
      name: row.portalClassName,
      scheduleType: row.scheduleType,
    })),
    studentCount: new Set(current.flatMap((row) => row.enrollments.map((entry) => entry.studentId)))
      .size,
  };
}

function teacherListWhere(
  input: z.infer<typeof teacherListInputSchema>,
  today: Date,
): Prisma.UserWhereInput {
  const eligible: Prisma.UserWhereInput = {
    OR: [
      { teacherProfile: null },
      { teacherProfile: { departureDate: null } },
      { teacherProfile: { departureDate: { gt: today } } },
    ],
  };
  const enabled: Prisma.UserWhereInput = {
    isEnabled: true,
    OR: [{ role: { in: ["ADMIN", "SYSTEM_ADMIN"] } }, eligible],
  };
  const where: Prisma.UserWhereInput = {
    deletedAt: null,
    AND: [
      teacherIdentityWhere,
      ...(input.active === "active" ? [eligible] : []),
      ...(input.active === "departed"
        ? [{ teacherProfile: { departureDate: { lte: today } } }]
        : []),
      ...(input.active === "scheduled"
        ? [{ teacherProfile: { departureDate: { gt: today } } }]
        : []),
      ...(input.access === "enabled" ? [enabled] : []),
      ...(input.access === "disabled" ? [{ NOT: enabled }] : []),
    ],
  };
  return where;
}

const teacherClassSelect = {
  id: true,
  internalCode: true,
  status: true,
  portalClassName: true,
  format: true,
  scheduleType: true,
  sharedStage: { select: { name: true, track: { select: { name: true } } } },
  semester: { select: { name: true } },
  scheduleSlots: {
    where: { deletedAt: null },
    select: { weekday: true, startTime: true, endTime: true },
  },
} satisfies Prisma.ClassSelect;

export function currentEnrollmentWhere(today: Date): Prisma.EnrollmentWhereInput {
  return {
    deletedAt: null,
    entryDate: { lte: today },
    OR: [{ exitDate: null }, { exitDate: { gt: today } }],
    actions: {
      none: { status: "SCHEDULED", kind: { in: ["PAUSE", "EXIT"] }, effectiveDate: { lte: today } },
    },
  };
}

type ListTeachersInput = {
  database: Database;
  input: z.infer<typeof teacherListInputSchema>;
  now: Date;
};
type CurrentClassCountsInput = {
  database: Database;
  teacherIds: string[];
  today: Date;
};
type TeacherOptionsInput = {
  database: Database;
  date: string;
  search: string;
};
type UncoveredMeetingsInput = {
  database: Database;
  input: { page: number; pageSize: number };
  now: Date;
};
type TeacherClassesInput = {
  database: Database;
  input: { id: string; page: number; pageSize: number };
  now: Date;
};
type TeacherCohortInput = {
  database: Database;
  teacherId: string;
  now: Date;
};

export function currentTeacherClassesWhere(
  teacherIds: string[],
  today: Date,
): Prisma.ClassWhereInput {
  return {
    deletedAt: null,
    status: "ACTIVE",
    semester: { deletedAt: null, startDate: { lte: today }, endDate: { gte: today } },
    OR: [
      { teacherId: { in: teacherIds } },
      { teacherAssignments: { some: { teacherId: { in: teacherIds }, supersededAt: null } } },
    ],
  };
}
