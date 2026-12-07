import { currentScholarshipContractWhere } from "./scholarship.js";
import { searchIds } from "../search.js";
import type { Prisma, TransactionClient } from "@lazuli/db";
import type { Weekday } from "@lazuli/domain";
import { effectiveTeacherId, saoPauloDateOnly, saoPauloMidnightToInstant } from "@lazuli/domain";
import type { StudentListInput, StudentListStatusFilter } from "@lazuli/validators";

/**
 * Query shapes for `students.list`: the status/search filter, the page read
 * (student + most recent open enrollment), and the header/tab counters. Kept
 * apart from list.ts so the orchestration there stays readable.
 */

export type StudentListDatabase = TransactionClient;

export type ScheduleSlot = { weekday: Weekday; startTime: Date };

const ACTIVE_STATUSES = ["ACTIVE"] as const;
const INACTIVE_STATUSES = ["INACTIVE", "SUSPENDED", "COMPLETED", "DROPPED"] as const;
const SITUATION_STATUS = {
  intake: "INTAKE",
  active: "ACTIVE",
  inactive: "INACTIVE",
  suspended: "SUSPENDED",
  completed: "COMPLETED",
  dropped: "DROPPED",
} as const;

/** Weekday order + pt-BR abbreviations for the schedule label. */
const WEEKDAYS: readonly (readonly [Weekday, string])[] = [
  ["MONDAY", "Seg"],
  ["TUESDAY", "Ter"],
  ["WEDNESDAY", "Qua"],
  ["THURSDAY", "Qui"],
  ["FRIDAY", "Sex"],
  ["SATURDAY", "Sáb"],
  ["SUNDAY", "Dom"],
];
const TIME_START_INDEX = 11;
const TIME_END_INDEX = 16;
const LABEL_SEPARATOR = " · ";
const LAST_WEEKDAY_SEPARATOR = " e ";
const DATE_ONLY_LENGTH = 10;
const TEEN_MIN_AGE = 13;
const ADULT_MIN_AGE = 18;

const openEnrollmentSelect = {
  id: true,
  classId: true,
  entryDate: true,
  exitDate: true,
  class: {
    select: {
      portalClassName: true,
      teacherId: true,
      teacherAssignments: {
        where: { deletedAt: null, supersededAt: null },
        orderBy: { effectiveDate: "desc" },
        take: 1,
        select: { teacherId: true, effectiveDate: true },
      },
      scheduleSlots: {
        where: { deletedAt: null },
        orderBy: [{ weekday: "asc" }, { startTime: "asc" }],
        select: { weekday: true, startTime: true },
      },
    },
  },
} satisfies Prisma.EnrollmentSelect;

const studentPageSelect = {
  id: true,
  fullName: true,
  status: true,
  contracts: { where: {}, select: { id: true }, take: 1 },
  phone: true,
  birthDate: true,
  enrollments: {
    where: {},
    orderBy: { entryDate: "desc" },
    take: 1,
    select: openEnrollmentSelect,
  },
} satisfies Prisma.StudentSelect;

type SelectedStudentPageRow = Prisma.StudentGetPayload<{ select: typeof studentPageSelect }>;
type SelectedEnrollment = SelectedStudentPageRow["enrollments"][number];
export type StudentPageRow = Omit<SelectedStudentPageRow, "enrollments"> & {
  enrollments: Array<
    Omit<SelectedEnrollment, "class"> & {
      class: Pick<SelectedEnrollment["class"], "portalClassName" | "scheduleSlots"> & {
        teacherName: string;
      };
    }
  >;
};
export type OpenEnrollmentRow = StudentPageRow["enrollments"][number];

type StudentListWhereInput = {
  status: StudentListStatusFilter;
  search?: string | undefined;
  situations?: StudentListInput["situations"];
  scholarship?: StudentListInput["scholarship"];
  ageRanges?: StudentListInput["ageRanges"];
  scheduleType?: StudentListInput["scheduleType"];
  classIds?: string[] | undefined;
  teacherIds?: string[] | undefined;
  registeredFrom?: string | undefined;
  registeredTo?: string | undefined;
  now?: Date | undefined;
};

function currentEnrollmentFilter(now: Date): Prisma.EnrollmentWhereInput {
  const today = new Date(saoPauloDateOnly(now));
  return {
    deletedAt: null,
    entryDate: { lte: today },
    OR: [{ exitDate: null }, { exitDate: { gt: today } }],
    actions: {
      none: { status: "SCHEDULED", kind: { in: ["PAUSE", "EXIT"] }, effectiveDate: { lte: today } },
    },
  };
}
function pageSelect(now: Date): typeof studentPageSelect {
  return {
    ...studentPageSelect,
    contracts: { ...studentPageSelect.contracts, where: currentScholarshipContractWhere(now) },
    enrollments: {
      ...studentPageSelect.enrollments,
      where: currentEnrollmentFilter(now),
      select: {
        ...openEnrollmentSelect,
        class: {
          select: {
            ...openEnrollmentSelect.class.select,
            teacherAssignments: {
              ...openEnrollmentSelect.class.select.teacherAssignments,
              where: {
                deletedAt: null,
                supersededAt: null,
                effectiveDate: { lte: new Date(saoPauloDateOnly(now)) },
              },
            },
          },
        },
      },
    },
  } as typeof studentPageSelect;
}
function enrollmentFilter(input: StudentListWhereInput): Prisma.StudentWhereInput {
  if (!input.scheduleType && !input.classIds?.length && !input.teacherIds?.length) return {};
  return {
    enrollments: {
      some: {
        ...currentEnrollmentFilter(input.now ?? new Date()),
        ...(input.classIds?.length ? { classId: { in: input.classIds } } : {}),
        class: enrollmentClassFilter(input),
      },
    },
  };
}

function enrollmentClassFilter(input: StudentListWhereInput): Prisma.ClassWhereInput {
  return {
    ...(input.scheduleType ? { scheduleType: input.scheduleType } : {}),
    ...(input.teacherIds?.length ? { teacherId: { in: input.teacherIds } } : {}),
  };
}
export function buildStudentListWhere(
  input: StudentListWhereInput,
  searchWhere: Prisma.StudentWhereInput,
): Prisma.StudentWhereInput {
  const situations = input.situations?.length
    ? input.situations.map((situation) => SITUATION_STATUS[situation])
    : undefined;
  return {
    deletedAt: null,
    AND: [
      situations ? { status: { in: situations } } : statusFilter(input.status),
      searchWhere,
      enrollmentFilter(input),
      scholarshipFilter(input),
      ageRangeFilter(input),
      input.registeredFrom ? { createdAt: { gte: dayStart(input.registeredFrom) } } : {},
      input.registeredTo ? { createdAt: { lt: dayStart(nextDay(input.registeredTo)) } } : {},
    ],
  };
}

function scholarshipFilter(input: StudentListWhereInput): Prisma.StudentWhereInput {
  if (input.scholarship?.length !== 1) return {};
  const contract = currentScholarshipContractWhere(input.now ?? new Date());
  return input.scholarship[0] === "scholarship"
    ? { contracts: { some: contract } }
    : { contracts: { none: contract } };
}

function ageRangeFilter(input: StudentListWhereInput): Prisma.StudentWhereInput {
  if (!input.ageRanges?.length) return {};
  const today = new Date(saoPauloDateOnly(input.now ?? new Date()));
  const teenCutoff = ageCutoff(today, TEEN_MIN_AGE);
  const adultCutoff = ageCutoff(today, ADULT_MIN_AGE);
  const ranges: Prisma.StudentWhereInput[] = input.ageRanges.map((range) => {
    if (range === "under13") return { birthDate: { gt: teenCutoff, lte: today } };
    if (range === "teen") return { birthDate: { gt: adultCutoff, lte: teenCutoff } };
    return { birthDate: { lte: adultCutoff } };
  });
  return { OR: ranges };
}

function ageCutoff(today: Date, years: number): Date {
  const cutoff = new Date(today);
  const month = cutoff.getUTCMonth();
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - years);
  if (cutoff.getUTCMonth() !== month) cutoff.setUTCDate(0);
  return cutoff;
}

function dayStart(day: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  return saoPauloMidnightToInstant({ year: year!, monthIndex: month! - 1, day: date! });
}

function nextDay(day: string): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, DATE_ONLY_LENGTH);
}

/** The `students.preview` read: one student in the same shape as a page row. */
export async function findStudentRow(input: {
  database: StudentListDatabase;
  id: string;
  now?: Date;
}): Promise<StudentPageRow | null> {
  const now = input.now ?? new Date();
  const row = await input.database.student.findFirst({
    where: { id: input.id, deletedAt: null },
    select: pageSelect(now),
  });
  if (row === null) return null;
  const students = await withCurrentTeachers({ database: input.database, rows: [row], now });
  return students[0]!;
}

export async function findStudentPage(input: {
  database: StudentListDatabase;
  values: {
    where: Prisma.StudentWhereInput;
    page: number;
    pageSize: StudentListInput["pageSize"];
    now?: Date;
  };
}): Promise<StudentPageRow[]> {
  const now = input.values.now ?? new Date();
  const rows = await input.database.student.findMany({
    where: input.values.where,
    orderBy: [{ fullName: "asc" }, { id: "asc" }],
    skip: (input.values.page - 1) * input.values.pageSize,
    take: input.values.pageSize,
    select: pageSelect(now),
  });
  return withCurrentTeachers({ database: input.database, rows, now });
}

/** Load only the effective teachers, once for the whole page (also used by preview). */
async function withCurrentTeachers(input: {
  database: StudentListDatabase;
  rows: SelectedStudentPageRow[];
  now: Date;
}): Promise<StudentPageRow[]> {
  const today = saoPauloDateOnly(input.now);
  const teacherIdFor = (
    row: SelectedEnrollment["class"],
    departureDates: Map<string, string | null>,
  ): string | null =>
    effectiveTeacherId({
      initialTeacherId: row.teacherId,
      assignments: row.teacherAssignments.map((assignment) => ({
        teacherId: assignment.teacherId,
        effectiveDate: assignment.effectiveDate.toISOString().slice(0, DATE_ONLY_LENGTH),
      })),
      departureDates,
      date: today,
    });
  const ids = [
    ...new Set(
      input.rows.flatMap((row) =>
        row.enrollments.map((enrollment) => teacherIdFor(enrollment.class, new Map())),
      ),
    ),
  ].filter((id): id is string => id !== null);
  const teachers =
    ids.length === 0
      ? []
      : await input.database.user.findMany({
          where: { id: { in: ids }, deletedAt: null },
          select: { id: true, name: true, teacherProfile: { select: { departureDate: true } } },
        });
  const byId = new Map(teachers.map((teacher) => [teacher.id, teacher]));
  const departures = new Map(
    teachers.map((teacher) => [
      teacher.id,
      teacher.teacherProfile?.departureDate?.toISOString().slice(0, DATE_ONLY_LENGTH) ?? null,
    ]),
  );
  return input.rows.map((row) => ({
    ...row,
    enrollments: row.enrollments.map((enrollment) => {
      const id = teacherIdFor(enrollment.class, departures);
      return {
        ...enrollment,
        class: {
          portalClassName: enrollment.class.portalClassName,
          scheduleSlots: enrollment.class.scheduleSlots,
          teacherName: id === null ? "Sem docente" : (byId.get(id)?.name ?? "Sem docente"),
        },
      };
    }),
  }));
}

export async function normalizedStudentSearch(
  database: StudentListDatabase,
  options: {
    search: string | undefined;
    now: Date;
  },
): Promise<Prisma.StudentWhereInput> {
  const { search, now } = options;

  if (!search) return {};
  const [students, classes, teachers] = await Promise.all([
    searchIds(database, { table: "Student", query: search }),
    searchIds(database, { table: "Class", query: search }),
    searchIds(database, { table: "User", query: search }),
  ]);
  if (!students || !classes || !teachers) return {};
  return {
    OR: [
      { id: students },
      {
        enrollments: {
          some: {
            ...currentEnrollmentFilter(now),
            class: { OR: [{ id: classes }, { teacher: { id: teachers } }] },
          },
        },
      },
    ],
  };
}

/** Tab counters share the current search so the tabs describe the same result set. */
export async function countStudentsByTab(input: {
  database: StudentListDatabase;
  search: string | undefined;
  now?: Date;
  searchWhere?: Prisma.StudentWhereInput;
}): Promise<{ all: number; active: number; intake: number; inactive: number }> {
  const searchWhere =
    input.searchWhere ??
    (await normalizedStudentSearch(input.database, {
      search: input.search,
      now: input.now ?? new Date(),
    }));
  const groups = await input.database.student.groupBy({
    by: ["status"],
    where: buildStudentListWhere({ status: "all" }, searchWhere),
    _count: { _all: true },
  });
  const counts = { all: 0, active: 0, intake: 0, inactive: 0 };
  for (const group of groups) {
    counts.all += group._count._all;
    if (group.status === "ACTIVE") counts.active += group._count._all;
    else if (group.status === "INTAKE") counts.intake += group._count._all;
    else if (INACTIVE_STATUSES.some((status) => status === group.status))
      counts.inactive += group._count._all;
  }
  return counts;
}

/** Header facts ("X alunos · Y turmas ativas"), independent of the current filters. */
export async function countHeaderFacts(input: {
  database: StudentListDatabase;
  semesterId: string | null;
  /** Reuse only an unfiltered student count from this same read. */
  totalStudents?: Promise<number>;
}): Promise<{ totalStudents: number; activeClasses: number }> {
  const [totalStudents, activeClasses] = await Promise.all([
    input.totalStudents ?? input.database.student.count({ where: { deletedAt: null } }),
    countActiveClasses(input.database, input.semesterId),
  ]);

  return { totalStudents, activeClasses };
}

/**
 * e.g. "Seg e Qua · 19:00", "Sáb · 09:00". `slots` arrives ordered by weekday then
 * start time, so the first slot carries the time shown for the class.
 */
export function toScheduleLabel(slots: readonly ScheduleSlot[]): string {
  const [firstSlot] = slots;

  if (firstSlot === undefined) {
    return "";
  }

  const weekdays: string[] = [];
  for (const slot of slots) {
    const label = weekdayLabel(slot.weekday);
    if (!weekdays.includes(label)) {
      weekdays.push(label);
    }
  }

  return `${joinWeekdays(weekdays)}${LABEL_SEPARATOR}${toWallTime(firstSlot.startTime)}`;
}

function countActiveClasses(
  database: StudentListDatabase,
  semesterId: string | null,
): Promise<number> {
  if (semesterId === null) {
    return Promise.resolve(0);
  }

  return database.class.count({
    where: { deletedAt: null, status: "ACTIVE", semesterId },
  });
}

function weekdayLabel(weekday: Weekday): string {
  return WEEKDAYS.find(([value]) => value === weekday)?.[1] ?? "";
}

function joinWeekdays(weekdays: readonly string[]): string {
  if (weekdays.length <= 1) {
    return weekdays.join("");
  }

  return [weekdays.slice(0, -1).join(", "), weekdays.at(-1)].join(LAST_WEEKDAY_SEPARATOR);
}

/** `@db.Time` values come back as 1970-01-01T<HH:mm>:00Z; the wall time is what we show. */
function toWallTime(time: Date): string {
  return time.toISOString().slice(TIME_START_INDEX, TIME_END_INDEX);
}

function statusFilter(status: StudentListStatusFilter): Prisma.StudentWhereInput {
  if (status === "all") {
    return {};
  }

  return { status: { in: [...(status === "active" ? ACTIVE_STATUSES : INACTIVE_STATUSES)] } };
}
