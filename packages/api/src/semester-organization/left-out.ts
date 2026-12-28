import type { Prisma } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";
import { STUDENT_STATUS_LABELS } from "@lazuli/validators";
import { notFound } from "../trpc/errors.js";
import { dateOnly, type OrganizationContext } from "./data.js";
import { endedPlacements } from "./membership.js";
import { previousSemester } from "./prepare.js";

const include = {
  student: { select: { fullName: true, status: true } },
  class: {
    select: {
      portalClassName: true,
      status: true,
      semesterId: true,
      scheduleSlots: { where: { deletedAt: null }, select: { id: true }, take: 1 },
    },
  },
  progressRecords: {
    where: { deletedAt: null, endDate: null },
    select: { id: true, stage: { select: { trackId: true } } },
  },
} satisfies Prisma.EnrollmentInclude;
type Enrollment = Prisma.EnrollmentGetPayload<{ include: typeof include }>;
export type LeftOut = {
  studentId: string;
  enrollmentId: string;
  name: string;
  className: string;
  reason: string;
};

const EXIT: Record<NonNullable<Enrollment["exitReason"]>, string> = {
  COMPLETED: "Curso concluído em",
  TRANSFERRED: "Transferido em",
  DROPPED: "Matrícula encerrada em",
  SUSPENDED: "Matrícula pausada em",
  CORRECTION: "Matrícula corrigida em",
};
/** In a semester under way, preparing leaves alone who already has a place here. */
const OTHER_COURSE = "Já está em outra turma neste semestre; este outro curso não foi trazido";
const brazilian = (date: Date): string => dateOnly(date).split("-").toReversed().join("/");

/** Mirrors what `prepareSemester` passes over. Null when it would bring them. */
function reasonFor(
  { student, class: group, ...enrollment }: Enrollment,
  { today, semesterId }: { today: string; semesterId: string },
): string | null {
  if (enrollment.exitDate && dateOnly(enrollment.exitDate) <= today)
    return `${EXIT[enrollment.exitReason ?? "DROPPED"]} ${brazilian(enrollment.exitDate)}`;
  if (student.status !== "ACTIVE")
    return `Situação do cadastro: ${STUDENT_STATUS_LABELS[student.status]}`;
  if (dateOnly(enrollment.entryDate) > today)
    return `Entrada marcada para ${brazilian(enrollment.entryDate)}`;
  if (enrollment.progressRecords.length === 0) return "Sem estágio registrado na matrícula";
  if (group.status !== "ACTIVE") return "Turma encerrada";
  if (group.semesterId === semesterId && group.scheduleSlots.length === 0)
    return "Turma sem horário";
  return null;
}

type Proposal = Pick<
  Prisma.SemesterPlacementGetPayload<Prisma.SemesterPlacementDefaultArgs>,
  "studentId" | "trackId" | "sourceProgressId" | "sourceEnrollmentId" | "enrollmentId"
>;

/** Whether one of the proposals of this student is about this course. */
function proposed(enrollment: Enrollment, rows: readonly Proposal[]): boolean {
  return rows.some(
    (row) =>
      row.enrollmentId === enrollment.id ||
      row.sourceEnrollmentId === enrollment.id ||
      enrollment.progressRecords.some(
        ({ id, stage }) => id === row.sourceProgressId || stage.trackId === row.trackId,
      ),
  );
}

/** A student with a proposal can still have another course going on, which nobody proposed. */
function forgottenCourse(
  enrollments: readonly Enrollment[],
  { rows, today }: { rows: readonly Proposal[]; today: string },
): Enrollment | undefined {
  return enrollments.findLast(
    (enrollment) =>
      (!enrollment.exitDate || dateOnly(enrollment.exitDate) > today) &&
      !proposed(enrollment, rows),
  );
}

function byStudent<Row extends { studentId: string }>(rows: readonly Row[]): Map<string, Row[]> {
  const groups = new Map<string, Row[]>();
  for (const row of rows) groups.set(row.studentId, [...(groups.get(row.studentId) ?? []), row]);
  return groups;
}

/** Who studied in the semester before, or already in this one, and has no proposal here, and why. Each course counts. */
export async function studentsLeftOut(
  context: OrganizationContext,
  semesterId: string,
): Promise<LeftOut[]> {
  const semester = await context.database.period.findUnique({ where: { id: semesterId } });
  if (!semester) throw notFound("Semestre não encontrado.");
  const today = saoPauloDateOnly(context.now);
  const source = await previousSemester(context, semester);
  const semesters = [
    ...(source ? [source.id] : []),
    ...(dateOnly(semester.startDate) <= today ? [semester.id] : []),
  ];
  const [enrollments, placements, ended] = await Promise.all([
    context.database.enrollment.findMany({
      where: {
        class: { semesterId: { in: semesters }, deletedAt: null },
        student: { deletedAt: null },
        OR: [{ exitReason: null }, { exitReason: { not: "CORRECTION" } }],
      },
      include,
      orderBy: [{ entryDate: "asc" }, { createdAt: "asc" }],
    }),
    context.database.semesterPlacement.findMany({
      where: { semesterId, deletedAt: null },
      select: {
        id: true,
        studentId: true,
        trackId: true,
        sourceProgressId: true,
        sourceEnrollmentId: true,
        enrollmentId: true,
      },
    }),
    endedPlacements(context, { semesterId }),
  ]);
  const underWay = dateOnly(semester.startDate) <= today;
  const live = byStudent(placements.filter((row) => !ended.has(row.id)));
  return [...byStudent(enrollments)]
    .flatMap(([studentId, courses]) => {
      const rows = live.get(studentId);
      // Without a proposal, the last enrollment tells where the student stands.
      const enrollment = rows ? forgottenCourse(courses, { rows, today }) : courses.at(-1);
      if (!enrollment) return [];
      const other =
        rows && underWay && enrollment.class.semesterId !== semester.id ? OTHER_COURSE : null;
      const reason = reasonFor(enrollment, { today, semesterId }) ?? other;
      return reason === null
        ? []
        : [
            {
              studentId,
              enrollmentId: enrollment.id,
              name: enrollment.student.fullName,
              className: enrollment.class.portalClassName,
              reason,
            },
          ];
    })
    .toSorted((one, other) => one.name.localeCompare(other.name, "pt-BR"));
}
