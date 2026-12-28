import { normalizedKysely, searchMatchKysely } from "../search.js";
import { sql, type RawBuilder } from "kysely";
import { jsonArrayFrom } from "kysely/helpers/postgres";
import { normalizeSearch, saoPauloDateOnly } from "@lazuli/domain";
import type { OrganizationContext } from "./data.js";
import { notFound } from "../trpc/errors.js";
import { placementEnded } from "./membership.js";
import type { Prisma } from "@lazuli/db";

const PAGE_SIZE = 25;
const STUDENT_ID = "student.id";
type StudentModel = Prisma.StudentGetPayload<Prisma.StudentDefaultArgs>;
type ClassModel = Prisma.ClassGetPayload<Prisma.ClassDefaultArgs>;
type StudentListRow = {
  id: string;
  name: string;
  status: StudentModel["status"];
  /** Tells apart two people with the same name. */
  birthDate: string | null;
  guardianName: string | null;
  current: Array<{
    id: string;
    stageCode: string;
    className: string;
    scheduleType: ClassModel["scheduleType"];
  }>;
  /** The classes of this semester the student is already in, even if the first day is ahead. */
  entered: Array<{ className: string; entryDate: string }>;
};
type StudentList = { rows: StudentListRow[]; total: number; page: number; pageSize: number };
const progressInclude = {
  stage: {
    include: {
      track: { include: { stages: { where: { deletedAt: null }, orderBy: { sequence: "asc" } } } },
    },
  },
  enrollment: {
    include: {
      class: { include: { semester: { select: { name: true } } } },
      actions: {
        where: { status: "SCHEDULED", deletedAt: null, kind: { in: ["PAUSE", "EXIT"] } },
        select: { effectiveDate: true },
      },
    },
  },
  assessment: { select: { decision: true, confirmedAt: true } },
  stagePlan: { select: { plannedEndOn: true } },
} satisfies Prisma.PedagogicalProgressInclude;
type Progress = Prisma.PedagogicalProgressGetPayload<{ include: typeof progressInclude }>;
type Lead = Prisma.AdmissionCandidateGetPayload<Prisma.AdmissionCandidateDefaultArgs>;
type StudentDetail = {
  student: Pick<StudentModel, "id" | "fullName" | "status">;
  progress: Progress[];
  lead: Lead | null;
};

/** Every word, in any order, as in the search of the page; or the usual approximate match. */
function nameMatches(search: string): RawBuilder<boolean> {
  const name = sql.ref("student.full_name");
  const words = search
    .split(/\s+/u)
    .map((word) => normalizeSearch(word))
    .filter(Boolean);
  const close = searchMatchKysely(name, search);
  if (words.length < 2) return close;
  const every = words.map((word) => sql`strpos(${normalizedKysely(name)}, ${word}) > 0`);
  return sql<boolean>`(${close} OR (${sql.join(every, sql` AND `)}))`;
}

export async function organizationStudents(
  context: OrganizationContext,
  input: { semesterId: string; search: string; page: number; unassigned: boolean },
): Promise<StudentList> {
  const today = new Date(saoPauloDateOnly(context.now));
  let base = context.database.$kysely
    .selectFrom("Student as student")
    .where("student.deleted_at", "is", null)
    .where(nameMatches(input.search));
  if (input.unassigned) base = base.where(unassignedStudent(context, input.semesterId));
  const [total, rows] = await Promise.all([
    base.select(sql<number>`count(*)::int`.as("count")).executeTakeFirstOrThrow(),
    base
      .leftJoin("Guardian as guardian", (join) =>
        join.onRef("guardian.id", "=", "student.guardian_id").on("guardian.deleted_at", "is", null),
      )
      .select([
        STUDENT_ID,
        "student.full_name as name",
        "student.status",
        "guardian.full_name as guardianName",
      ])
      .select(sql<string | null>`student.birth_date::text`.as("birthDate"))
      .select((eb) =>
        jsonArrayFrom(
          eb
            .selectFrom("Enrollment as enrollment")
            .innerJoin("PedagogicalProgress as progress", "progress.enrollment_id", "enrollment.id")
            .innerJoin("Stage as stage", "stage.id", "progress.stage_id")
            .innerJoin("Class as class", "class.id", "enrollment.class_id")
            .select([
              "progress.id",
              "stage.internal_code as stageCode",
              "class.portal_class_name as className",
              "class.schedule_type as scheduleType",
            ])
            .whereRef("enrollment.student_id", "=", STUDENT_ID)
            .where("enrollment.deleted_at", "is", null)
            .where("progress.deleted_at", "is", null)
            .where("enrollment.entry_date", "<=", today)
            .where("progress.start_date", "<=", today)
            .where(sql<boolean>`(enrollment.exit_date IS NULL OR enrollment.exit_date > ${today})`)
            .where(sql<boolean>`(progress.end_date IS NULL OR progress.end_date >= ${today})`),
        ).as("current"),
      )
      .select((eb) =>
        jsonArrayFrom(
          eb
            .selectFrom("Enrollment as entry")
            .innerJoin("Class as room", "room.id", "entry.class_id")
            .select("room.portal_class_name as className")
            .select(sql<string>`entry.entry_date::text`.as("entryDate"))
            .whereRef("entry.student_id", "=", STUDENT_ID)
            .where("entry.deleted_at", "is", null)
            .where("room.semester_id", "=", input.semesterId)
            .where(sql<boolean>`(entry.exit_date IS NULL OR entry.exit_date > ${today})`)
            .orderBy("entry.entry_date"),
        ).as("entered"),
      )
      .orderBy("student.full_name")
      .orderBy(STUDENT_ID)
      .offset((input.page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .execute(),
  ]);
  return { rows, total: total.count, page: input.page, pageSize: 25 };
}

/** Nobody proposed them here, or the enrollment that came from the proposal is over. */
function unassignedStudent(context: OrganizationContext, semesterId: string): RawBuilder<boolean> {
  return sql<boolean>`
    NOT EXISTS (
        SELECT 1 FROM "SemesterPlacement" AS placement
        WHERE placement.student_id = student.id
          AND placement.semester_id = ${semesterId}::uuid
          AND placement.deleted_at IS NULL
          AND NOT ${placementEnded(context.now)}
      )
  `;
}
type OrganizationStudentOptions = { studentId: string; semesterId: string };

export async function organizationStudent(
  context: OrganizationContext,
  options: OrganizationStudentOptions,
): Promise<StudentDetail> {
  const { studentId } = options;

  const today = new Date(saoPauloDateOnly(context.now));
  const student = await context.database.student.findUnique({
    where: { id: studentId },
    select: { id: true, fullName: true, status: true },
  });
  if (!student) throw notFound("Aluno não encontrado.");
  const [progress, lead] = await Promise.all([
    context.database.pedagogicalProgress.findMany({
      where: {
        deletedAt: null,
        endDate: null,
        startDate: { lte: today },
        enrollment: { studentId, deletedAt: null, exitDate: null, entryDate: { lte: today } },
      },
      include: progressInclude,
    }),
    context.database.admissionCandidate.findFirst({
      where: { studentId, deletedAt: null },
      orderBy: { updatedAt: "desc" },
    }),
  ]);
  return { student, progress, lead };
}
