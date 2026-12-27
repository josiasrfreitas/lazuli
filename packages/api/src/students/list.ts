import { pendingReenrollmentIds } from "../dashboard/reenrollment.js";
import { loadNamesakes } from "./namesakes.js";
import { studentPendingFilter } from "./list-pending.js";
import { readStudentPendingFacts } from "./list-pending-facts.js";
import { studentsWithPendingRegistration } from "./pending-actions.js";
import type { Prisma } from "@lazuli/db";
import {
  resolveSemesterForDate,
  saoPauloDateOnly,
  SemesterBucketError,
  type SemesterWindow,
} from "@lazuli/domain";
import type {
  Namesake,
  StudentListInput,
  StudentListOutput,
  StudentListRow,
} from "@lazuli/validators";
import { responsibilitySelect, usualTeacherOn } from "../teachers/responsibility.js";
import { computeEnrollmentsPercentInWindow } from "../attendance/percent.js";
import { finance, type StudentOverdueTotal } from "../finance/index.js";
import { TRPCError } from "@trpc/server";
import { notFound } from "../trpc/errors.js";
import { selectsByFinance } from "./finance-pending.js";
import { isMinorInSaoPaulo } from "./date-rules.js";
import { STUDENT_NOT_FOUND_MESSAGE } from "./errors.js";
import {
  buildStudentListWhere,
  normalizedStudentSearch,
  countHeaderFacts,
  countStudentsByTab,
  findStudentRow,
  findStudentPage,
  toScheduleLabel,
  type OpenEnrollmentRow,
  type StudentListDatabase,
  type StudentPageRow,
} from "./list-query.js";

/**
 * The paginated students listing behind `/alunos`: one row already answers
 * "which class, is the student attending, are they up to date". Attendance is
 * scoped to the semester containing `now`; when no semester covers that date the
 * column degrades to "sem dados" instead of failing the whole page.
 */

/**
 * `finance` says whether the caller may see a student's contracts and receivables. Without it
 * the finance fact of every row is withheld and the finance pending filters are refused. It
 * has no default, so each caller decides from the requester's capability.
 */
type FinanceAccess = { finance: boolean };
type ListStudentsValues = StudentListInput & { now: Date; staffUserId: string } & FinanceAccess;

type ListStudentsInput = {
  database: StudentListDatabase;
  values: ListStudentsValues;
};

type AttendanceFacts = StudentListRow["attendance"];

const NO_ATTENDANCE_DATA: AttendanceFacts = { percent: null, flagged: false };

export async function listStudents(input: ListStudentsInput): Promise<StudentListOutput> {
  assertFinanceFilterAllowed(input.values);
  const searchWhere = await normalizedStudentSearch(input.database, {
    search: input.values.search,
    now: input.values.now,
  });
  const where = await studentListWhere(input, searchWhere);
  await applyTeacherFilter(input, where);
  const semester = await resolveCurrentSemester(input.database, input.values.now);
  const { page, pageSize } = input.values;
  const countsPromise = countStudentsByTab({
    database: input.database,
    search: input.values.search,
    searchWhere,
    now: input.values.now,
  });
  const hasExtraFilters = hasAdditionalStudentFilters(input.values);
  const [students, counts, header, total] = await Promise.all([
    findStudentPage({
      database: input.database,
      values: { where, page, pageSize, now: input.values.now },
    }),
    countsPromise,
    countHeaderFacts({
      database: input.database,
      semesterId: semester?.id ?? null,
      ...(input.values.search ? {} : { totalStudents: countsPromise.then((counts) => counts.all) }),
    }),
    hasExtraFilters
      ? input.database.student.count({ where })
      : countsPromise.then((counts) => counts[input.values.status]),
  ]);

  const [rows, pendingFacts] = await Promise.all([
    buildRows({ database: input.database, values: input.values, students, semester }),
    readStudentPendingFacts(input.database, {
      kinds: input.values.pending ?? [],
      studentIds: students.map((student) => student.id),
      now: input.values.now,
    }),
  ]);

  return {
    rows: input.values.pending?.length
      ? rows.map((row) => ({ ...row, pendingFacts: pendingFacts.get(row.id) ?? {} }))
      : rows,
    page,
    pageSize,
    pageCount: pageCountFor(total, pageSize),
    total,
    counts,
    ...header,
  };
}

/** A profile without contracts-receivables may not select students by their finance state. */
function assertFinanceFilterAllowed(values: ListStudentsValues): void {
  if (!values.finance && selectsByFinance(values)) throw new TRPCError({ code: "FORBIDDEN" });
}

async function studentListWhere(
  input: ListStudentsInput,
  searchWhere: Parameters<typeof buildStudentListWhere>[1],
): Promise<Prisma.StudentWhereInput> {
  const base = buildStudentListWhere({ ...input.values, teacherIds: [] }, searchWhere);
  if (input.values.pendingReenrollment)
    base.id = { in: await pendingReenrollmentIds(input.database, input.values.now) };
  if (!input.values.pending?.length) return base;
  const pending = await studentPendingFilter(input.database, {
    kinds: input.values.pending,
    now: input.values.now,
    match: input.values.pendingMatch,
  });
  return { AND: [base, pending] };
}

function hasAdditionalStudentFilters(values: StudentListInput): boolean {
  return Boolean(
    [
      values.pending,
      values.situations,
      values.scholarship,
      values.ageRanges,
      values.classIds,
      values.teacherIds,
    ].some((selection) => selection?.length) ||
    values.pendingReenrollment ||
    values.scheduleType ||
    values.registeredFrom ||
    values.registeredTo,
  );
}

type PreviewStudentInput = {
  database: StudentListDatabase;
  values: { id: string; now: Date; staffUserId: string } & FinanceAccess;
};

/**
 * One student in the exact row shape of `students.list`. The preview panel is
 * opened by `?aluno=<id>` and must render the same derived facts even when the
 * row is not on the currently loaded page (direct link, changed filters).
 */
export async function previewStudent(input: PreviewStudentInput): Promise<StudentListRow> {
  const student = await findStudentRow({
    database: input.database,
    id: input.values.id,
    now: input.values.now,
  });

  if (student === null) {
    throw notFound(STUDENT_NOT_FOUND_MESSAGE);
  }

  const semester = await resolveCurrentSemester(input.database, input.values.now);
  const [row] = await buildRows({
    database: input.database,
    values: input.values,
    students: [student],
    semester,
  });

  if (row === undefined) {
    throw notFound(STUDENT_NOT_FOUND_MESSAGE);
  }

  return row;
}

type BuildRowsInput = {
  database: StudentListDatabase;
  values: { now: Date; staffUserId: string } & FinanceAccess;
  students: StudentPageRow[];
  semester: SemesterWindow | null;
};

/** Also drives `students.preview`, which renders a single row by student id. */
export async function buildRows(input: BuildRowsInput): Promise<StudentListRow[]> {
  const [attendanceByStudent, financeByStudent, pendingRegistration, namesakes] = await Promise.all(
    [
      readAttendanceByStudent(input),
      readFinanceByStudent(input),
      studentsWithPendingRegistration(input.database, {
        finance: input.values.finance,
        ids: input.students.map((row) => row.id),
        now: input.values.now,
      }),
      loadNamesakes(input.database, {
        studentIds: input.students.map((row) => row.id),
        now: input.values.now,
      }),
    ],
  );

  return input.students.map((student) => ({
    id: student.id,
    fullName: student.fullName,
    ...withNamesake(namesakes.get(student.id)),
    registrationPending: pendingRegistration.has(student.id),
    isMinor: isMinorInSaoPaulo({ birthDate: student.birthDate, now: input.values.now }),
    status: student.status,
    ...(input.values.finance ? { isScholarshipStudent: student.contracts.length > 0 } : {}),
    phone: student.phone,
    enrollment: toEnrollmentFacts(student.enrollments[0]),
    attendance: attendanceByStudent.get(student.id) ?? NO_ATTENDANCE_DATA,
    finance: input.values.finance
      ? toFinanceFacts(financeByStudent.get(student.id))
      : { kind: "withheld" },
  }));
}

function withNamesake(namesake: Namesake | undefined): Pick<StudentListRow, "namesake"> {
  return namesake ? { namesake } : {};
}

/** One batch for the page, preserving the window of each selected enrollment. */
async function readAttendanceByStudent(
  input: BuildRowsInput,
): Promise<Map<string, AttendanceFacts>> {
  if (input.semester === null) return new Map();
  const enrollments = input.students.flatMap((student) => student.enrollments.slice(0, 1));
  const byEnrollment = await computeEnrollmentsPercentInWindow({
    database: input.database,
    values: { enrollments, semester: input.semester },
  });
  return new Map(
    input.students.map((student) => {
      const enrollment = student.enrollments[0];
      const progress = enrollment === undefined ? undefined : byEnrollment.get(enrollment.id);
      return [
        student.id,
        progress === undefined
          ? NO_ATTENDANCE_DATA
          : {
              percent: progress.percent,
              flagged: progress.flagged,
            },
      ];
    }),
  );
}

/** Without the capability nothing about the students' receivables is read. */
async function readFinanceByStudent(
  input: BuildRowsInput,
): Promise<Map<string, StudentOverdueTotal>> {
  if (!input.values.finance) return new Map();
  const totals = await finance(input.database, input.values.staffUserId).studentOverdueTotals({
    studentIds: input.students.map((student) => student.id),
    now: input.values.now,
  });

  return new Map(totals.map((total) => [total.studentId, total]));
}

function toEnrollmentFacts(
  enrollment: OpenEnrollmentRow | undefined,
): StudentListRow["enrollment"] {
  if (enrollment === undefined) {
    return null;
  }

  return {
    enrollmentId: enrollment.id,
    classId: enrollment.classId,
    classCode: enrollment.class.portalClassName,
    scheduleLabel: toScheduleLabel(enrollment.class.scheduleSlots),
    teacherName: enrollment.class.teacherName,
  };
}

function toFinanceFacts(total: StudentOverdueTotal | undefined): StudentListRow["finance"] {
  if (total === undefined || !total.hasActiveOrder) {
    return { kind: "none" };
  }

  if (total.overdueCents <= 0) {
    return { kind: "upToDate" };
  }

  return { kind: "overdue", overdueCents: total.overdueCents };
}

/** A date outside every semester window is a setup gap, not a reason to fail the listing. */
export async function resolveCurrentSemester(
  database: StudentListDatabase,
  now: Date,
): Promise<SemesterWindow | null> {
  const semesters = await database.period.findMany({
    where: { deletedAt: null },
    select: { id: true, name: true, startDate: true, endDate: true },
  });

  try {
    return resolveSemesterForDate(now, semesters);
  } catch (error) {
    if (error instanceof SemesterBucketError) {
      return null;
    }

    throw error;
  }
}

function pageCountFor(total: number, pageSize: StudentListInput["pageSize"]): number {
  return Math.max(Math.ceil(total / pageSize), 1);
}

async function applyTeacherFilter(
  input: ListStudentsInput,
  where: Prisma.StudentWhereInput,
): Promise<void> {
  if (input.values.teacherIds?.length) {
    const classes = await input.database.class.findMany({
      where: {
        deletedAt: null,
        OR: [
          { teacherId: { in: input.values.teacherIds } },
          { teacherAssignments: { some: { teacherId: { in: input.values.teacherIds } } } },
        ],
      },
      select: { id: true, ...responsibilitySelect },
    });
    const today = new Date(saoPauloDateOnly(input.values.now));
    const classIds = classes
      .filter((row) => {
        const teacher = usualTeacherOn(row, today);
        return teacher && input.values.teacherIds?.includes(teacher.id);
      })
      .map((row) => row.id);
    where.AND = [
      ...(where.AND ? (Array.isArray(where.AND) ? where.AND : [where.AND]) : []),
      {
        enrollments: {
          some: {
            deletedAt: null,
            classId: { in: classIds },
            entryDate: { lte: today },
            OR: [{ exitDate: null }, { exitDate: { gt: today } }],
          },
        },
      },
    ];
  }
}
