import { sql, type RawBuilder } from "kysely";
import { saoPauloDateOnly } from "@lazuli/domain";
import { dateOnly, type OrganizationContext } from "./data.js";

/**
 * Published, and that enrollment is over: the student may come in again. A transfer to a class they
 * still attend is not an end, and an enrollment that lasted until the semester closed was completed
 * there. Expects `placement` as the alias of the proposal.
 */
export function placementEnded(now: Date): RawBuilder<boolean> {
  const today = saoPauloDateOnly(now);
  return sql<boolean>`
    (
      placement.published_at IS NOT NULL AND placement.declined_at IS NULL AND EXISTS (
        SELECT 1 FROM "Enrollment" AS ended
        JOIN "Semester" AS period ON period.id = placement.semester_id
        WHERE ended.id = placement.enrollment_id
          AND (ended.deleted_at IS NOT NULL OR (
            ended.exit_date <= ${today}::date AND ended.exit_date < period.end_date
            AND (ended.exit_reason IS DISTINCT FROM 'TRANSFERRED' OR NOT EXISTS (
              SELECT 1 FROM "Enrollment" AS going
              WHERE going.student_id = placement.student_id AND going.deleted_at IS NULL
                AND (going.exit_date IS NULL OR going.exit_date > ${today}::date)
            ))
          ))
      )
    )
  `;
}

/** The proposals of the semester whose published enrollment is over. */
export async function endedPlacements(
  context: OrganizationContext,
  { semesterId, studentId }: { semesterId: string; studentId?: string },
): Promise<Set<string>> {
  let query = context.database.$kysely
    .selectFrom("SemesterPlacement as placement")
    .select("placement.id")
    .where("placement.semester_id", "=", semesterId)
    .where("placement.deleted_at", "is", null)
    .where(placementEnded(context.now));
  if (studentId) query = query.where("placement.student_id", "=", studentId);
  const rows = await query.execute();
  return new Set(rows.map((row) => row.id));
}

/** Whether the enrollment a proposal starts from is over, so there is nothing to continue. */
export function originEnded(
  enrollment: { deletedAt: Date | null; exitDate: Date | null } | null,
  now: Date,
): boolean {
  return Boolean(
    enrollment &&
    (enrollment.deletedAt ||
      (enrollment.exitDate && dateOnly(enrollment.exitDate) <= saoPauloDateOnly(now))),
  );
}

/** An open enrollment that would refuse this proposal at publication. */
export type EnrollmentConflict = {
  enrollmentId: string;
  classId: string;
  className: string;
  semesterName: string;
};

/**
 * The same rule as `conflictingStudents`, told while the proposal is still a draft. The origin does
 * not count: publishing closes it.
 */
export async function placementConflicts(
  context: OrganizationContext,
  semesterId: string,
): Promise<Map<string, EnrollmentConflict>> {
  const { rows } = await sql<EnrollmentConflict & { id: string }>`
    SELECT DISTINCT ON (placement.id) placement.id, enrollment.id AS "enrollmentId",
      class.id AS "classId", class.portal_class_name AS "className", period.name AS "semesterName"
    FROM "SemesterPlacement" AS placement
    JOIN "Semester" AS target ON target.id = placement.semester_id
    LEFT JOIN "SemesterClassPlan" AS plan ON plan.id = placement.plan_id
    JOIN "Enrollment" AS enrollment ON enrollment.student_id = placement.student_id
      AND enrollment.deleted_at IS NULL AND enrollment.exit_date IS NULL
      AND enrollment.id IS DISTINCT FROM placement.source_enrollment_id
    JOIN "Class" AS class ON class.id = enrollment.class_id
    JOIN "Semester" AS period ON period.id = class.semester_id
    WHERE placement.semester_id = ${semesterId}::uuid AND placement.deleted_at IS NULL
      AND placement.published_at IS NULL AND placement.declined_at IS NULL
      AND (enrollment.class_id = plan.class_id OR (
        EXISTS (
          SELECT 1 FROM "PedagogicalProgress" AS progress
          JOIN "Stage" AS stage ON stage.id = progress.stage_id AND stage.deleted_at IS NULL
          WHERE progress.enrollment_id = enrollment.id AND progress.deleted_at IS NULL
            AND progress.end_date IS NULL AND stage.track_id = placement.track_id
        ) AND NOT EXISTS (
          SELECT 1 FROM "EnrollmentAction" AS action
          WHERE action.enrollment_id = enrollment.id AND action.status = 'SCHEDULED'
            AND action.kind IN ('PAUSE', 'EXIT')
            AND action.effective_date <= coalesce(placement.effective_date, target.start_date)
        )
      ))
    ORDER BY placement.id, enrollment.entry_date DESC, enrollment.id
  `.execute(context.database.$kysely);
  return new Map(rows.map(({ id, ...conflict }) => [id, conflict]));
}

export const conflictBlockers = (conflict: EnrollmentConflict | null): string[] =>
  conflict ? [`Já tem matrícula aberta em ${conflict.className} (${conflict.semesterName})`] : [];

/** Proposals of a waiting lead that publication would refuse, taking the whole class with it. */
export async function unconfirmedLeads(
  context: OrganizationContext,
  semesterId: string,
): Promise<Set<string>> {
  const { rows } = await sql<{ id: string }>`
    SELECT placement.id
    FROM "SemesterPlacement" AS placement
    JOIN "AdmissionCandidate" AS lead ON lead.student_id = placement.student_id
      AND lead.status = 'WAITING' AND lead.deleted_at IS NULL
    WHERE placement.semester_id = ${semesterId}::uuid AND placement.deleted_at IS NULL
      AND placement.published_at IS NULL AND placement.declined_at IS NULL
      AND (lead.english_experience = 'UNKNOWN' OR lead.stage_id IS DISTINCT FROM placement.stage_id)
  `.execute(context.database.$kysely);
  return new Set(rows.map((row) => row.id));
}

export const leadBlockers = (unconfirmed: boolean): string[] =>
  unconfirmed ? ["Confirme a experiência e o estágio no cadastro do lead"] : [];
