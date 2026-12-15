import { occurrenceScope } from "../occurrences/data.js";
import type { TransactionClient } from "@lazuli/db";
import type { RecordContext } from "../class-records/data.js";
import { teacherMetrics } from "../teachers/metrics.js";
import type { TeacherMetricsSummary } from "../teachers/metrics-types.js";

/**
 * The teacher's own view of the current-cohort indicators the coordination reads.
 * It omits the aggregate teacher score, which only makes sense next to colleagues, and the
 * coordination's attention list (the teacher's home already has its own pending work), and
 * counts only the occurrences the teacher may open under the follow-up visibility rule.
 */
export type TeacherSelfMetrics = Omit<TeacherMetricsSummary, "score" | "attention">;

export async function teacherSelfMetrics(
  context: RecordContext & { database: TransactionClient },
): Promise<TeacherSelfMetrics> {
  const summary = await teacherMetrics(context.database, {
    teacherId: context.staffUser.id,
    now: context.now,
    visibleOccurrences: occurrenceScope(context),
  });
  return withoutTeacherScore(summary);
}

export function withoutTeacherScore(summary: TeacherMetricsSummary): TeacherSelfMetrics {
  return {
    from: summary.from,
    through: summary.through,
    semesters: summary.semesters,
    coveredStudents: summary.coveredStudents,
    studentCount: summary.studentCount,
    assessedStudents: summary.assessedStudents,
    gradeCount: summary.gradeCount,
    ambiguousGrades: summary.ambiguousGrades,
    grades: summary.grades,
    attendance: summary.attendance,
    calls: summary.calls,
    students: summary.students,
    books: summary.books,
    classes: summary.classes,
    occurrences: summary.occurrences,
  };
}
