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
  progressRecords: { where: { deletedAt: null, endDate: null }, select: { id: true }, take: 1 },
} satisfies Prisma.EnrollmentInclude;
type Enrollment = Prisma.EnrollmentGetPayload<{ include: typeof include }>;
export type LeftOut = { studentId: string; name: string; className: string; reason: string };

const EXIT: Record<NonNullable<Enrollment["exitReason"]>, string> = {
  COMPLETED: "Curso concluído em",
  TRANSFERRED: "Transferido em",
  DROPPED: "Matrícula encerrada em",
  SUSPENDED: "Matrícula pausada em",
  CORRECTION: "Matrícula corrigida em",
};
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

/** Who studied in the semester before, or already in this one, and has no proposal here, and why. */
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
      select: { id: true, studentId: true },
    }),
    endedPlacements(context, { semesterId }),
  ]);
  const placed = new Set(
    placements.filter((row) => !ended.has(row.id)).map((row) => row.studentId),
  );
  // The last enrollment tells where each student stands.
  const latest = new Map(enrollments.map((enrollment) => [enrollment.studentId, enrollment]));
  return [...latest.values()]
    .flatMap((enrollment) => {
      if (placed.has(enrollment.studentId)) return [];
      const reason = reasonFor(enrollment, { today, semesterId });
      return reason === null
        ? []
        : [
            {
              studentId: enrollment.studentId,
              name: enrollment.student.fullName,
              className: enrollment.class.portalClassName,
              reason,
            },
          ];
    })
    .toSorted((one, other) => one.name.localeCompare(other.name, "pt-BR"));
}
