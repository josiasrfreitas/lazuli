import type { Prisma } from "@lazuli/db";
import { resolveSemesterForDate, sessionEndInstant, type SemesterWindow } from "@lazuli/domain";
import { sessionsGeneratePayloadSchema, type SessionsGeneratePayload } from "@lazuli/job-contracts";
import { sessionGenerationStartDay } from "./env.js";

const DATE_ONLY_LENGTH = 10;
const MILLISECONDS_PER_DAY = 86_400_000;

const sessionClassSelect = {
  id: true,
  startDate: true,
  semester: { select: { id: true, name: true, startDate: true, endDate: true } },
  scheduleSlots: {
    where: { deletedAt: null },
    select: { id: true, weekday: true, startTime: true, endTime: true },
  },
} as const satisfies Prisma.ClassSelect;
type SessionGenerationDatabase = {
  class: {
    findMany: (args: {
      where: Prisma.ClassWhereInput;
      select: typeof sessionClassSelect;
    }) => Promise<SessionGenerationClass[]>;
  };
  period: {
    findMany: (args: {
      where: Prisma.PeriodWhereInput;
      select: { id: true; name: true; startDate: true; endDate: true };
    }) => Promise<SemesterWindow[]>;
  };
  schoolClosedDay: {
    findMany: (args: {
      where: Prisma.SchoolClosedDayWhereInput;
      select: { date: true };
    }) => Promise<{ date: Date }[]>;
  };
  classSession: {
    createMany: (args: {
      data: SessionRow[];
      skipDuplicates: boolean;
    }) => Promise<Prisma.BatchPayload>;
  };
};

type SessionGenerationClass = {
  id: string;
  startDate: Date | null;
  semester: SemesterWindow;
  scheduleSlots: SessionGenerationSlot[];
};

type SessionGenerationSlot = {
  id: string;
  weekday: WeekdayName;
  startTime: Date;
  endTime: Date;
};

type SessionRow = {
  classId: string;
  scheduleSlotId: string;
  date: Date;
  startTime: Date;
  endTime: Date;
};

type WeekdayName =
  | "MONDAY"
  | "TUESDAY"
  | "WEDNESDAY"
  | "THURSDAY"
  | "FRIDAY"
  | "SATURDAY"
  | "SUNDAY";

export type SessionGenerationResult = {
  classesMatched: number;
  sessionsCreated: number;
  sessionsPlanned: number;
};

export async function generateClassSessions(input: {
  database: SessionGenerationDatabase;
  payload: SessionsGeneratePayload;
  notBefore?: Date;
  dateWindow?: { from: Date; through: Date };
}): Promise<SessionGenerationResult> {
  const payload = sessionsGeneratePayloadSchema.parse(input.payload);
  const fromDay = sessionGenerationStartDay(input.notBefore ?? new Date());
  const classes = await loadSessionGenerationClasses({ database: input.database, payload });
  const semesters = await loadSemesterWindows(input.database);
  const closedDates = await loadClosedDates({ database: input.database, classes });
  const rows = planClassSessionRows({ classes, closedDates, semesters, fromDay }).filter(
    (row) =>
      (!input.notBefore ||
        sessionEndInstant({ date: row.date, endTime: row.startTime }) > input.notBefore) &&
      (!input.dateWindow ||
        (row.date >= input.dateWindow.from && row.date <= input.dateWindow.through)),
  );

  if (rows.length === 0) {
    return { classesMatched: classes.length, sessionsCreated: 0, sessionsPlanned: 0 };
  }

  const result = await input.database.classSession.createMany({
    data: rows,
    skipDuplicates: true,
  });

  return {
    classesMatched: classes.length,
    sessionsCreated: result.count,
    sessionsPlanned: rows.length,
  };
}

export function planClassSessionRows(input: {
  classes: readonly SessionGenerationClass[];
  closedDates: ReadonlySet<string>;
  semesters: readonly SemesterWindow[];
  fromDay?: Date;
}): SessionRow[] {
  return input.classes.flatMap((classRow) =>
    planRowsForClass({
      classRow,
      closedDates: input.closedDates,
      semesters: input.semesters,
      fromDay: input.fromDay,
    }),
  );
}

async function loadSessionGenerationClasses(input: {
  database: SessionGenerationDatabase;
  payload: SessionsGeneratePayload;
}): Promise<SessionGenerationClass[]> {
  const rows = await input.database.class.findMany({
    where: {
      status: "ACTIVE",
      deletedAt: null,
      ...scopeWhere(input.payload),
    },
    select: sessionClassSelect,
  });

  return rows;
}

function scopeWhere(payload: SessionsGeneratePayload): { id?: string; semesterId?: string } {
  if (payload.classId !== undefined) {
    return { id: payload.classId };
  }

  if (payload.semesterId !== undefined) {
    return { semesterId: payload.semesterId };
  }

  return {};
}

async function loadSemesterWindows(database: SessionGenerationDatabase): Promise<SemesterWindow[]> {
  return database.period.findMany({
    where: { deletedAt: null },
    select: { id: true, name: true, startDate: true, endDate: true },
  });
}

async function loadClosedDates(input: {
  database: SessionGenerationDatabase;
  classes: readonly SessionGenerationClass[];
}): Promise<ReadonlySet<string>> {
  const window = generationWindow(input.classes);

  if (window === null) {
    return new Set();
  }

  const rows = await input.database.schoolClosedDay.findMany({
    where: {
      deletedAt: null,
      date: { gte: window.startDate, lte: window.endDate },
    },
    select: { date: true },
  });

  return new Set(rows.map((row) => dateToDateOnly(row.date)));
}

function generationWindow(classes: readonly SessionGenerationClass[]): {
  startDate: Date;
  endDate: Date;
} | null {
  const [firstClass] = classes;

  if (firstClass === undefined) {
    return null;
  }

  let startDate = firstClass.startDate ?? firstClass.semester.startDate;
  let endDate = firstClass.semester.endDate;

  for (const classRow of classes) {
    startDate = new Date(
      Math.min(startDate.getTime(), (classRow.startDate ?? classRow.semester.startDate).getTime()),
    );
    endDate = new Date(Math.max(endDate.getTime(), classRow.semester.endDate.getTime()));
  }

  return { startDate, endDate };
}

function planRowsForClass(input: {
  classRow: SessionGenerationClass;
  closedDates: ReadonlySet<string>;
  semesters: readonly SemesterWindow[];
  fromDay: Date | undefined;
}): SessionRow[] {
  const rows: SessionRow[] = [];

  for (const date of dateRange(
    new Date(
      Math.max(
        input.classRow.startDate?.getTime() ?? 0,
        input.classRow.semester.startDate.getTime(),
        input.fromDay?.getTime() ?? 0,
      ),
    ),
    input.classRow.semester.endDate,
  )) {
    resolveSemesterForDate(date, input.semesters);

    if (!input.closedDates.has(dateToDateOnly(date))) {
      rows.push(...rowsForDate({ classRow: input.classRow, date }));
    }
  }

  return rows;
}

function rowsForDate(input: { classRow: SessionGenerationClass; date: Date }): SessionRow[] {
  const weekday = weekdayForDate(input.date);
  const slots = input.classRow.scheduleSlots.filter((slot) => slot.weekday === weekday);

  return slots.map((slot) => ({
    classId: input.classRow.id,
    scheduleSlotId: slot.id,
    date: input.date,
    startTime: slot.startTime,
    endTime: slot.endTime,
  }));
}

function dateRange(startDate: Date, endDate: Date): Date[] {
  const dates: Date[] = [];
  const endTime = dateOnlyUtc(endDate).getTime();

  for (
    let currentTime = dateOnlyUtc(startDate).getTime();
    currentTime <= endTime;
    currentTime += MILLISECONDS_PER_DAY
  ) {
    dates.push(new Date(currentTime));
  }

  return dates;
}

function dateOnlyUtc(value: Date): Date {
  return new Date(`${dateToDateOnly(value)}T00:00:00.000Z`);
}

function dateToDateOnly(value: Date): string {
  return value.toISOString().slice(0, DATE_ONLY_LENGTH);
}

function weekdayForDate(date: Date): WeekdayName {
  const weekdays: readonly WeekdayName[] = [
    "SUNDAY",
    "MONDAY",
    "TUESDAY",
    "WEDNESDAY",
    "THURSDAY",
    "FRIDAY",
    "SATURDAY",
  ];

  return weekdays[date.getUTCDay()] ?? "SUNDAY";
}
