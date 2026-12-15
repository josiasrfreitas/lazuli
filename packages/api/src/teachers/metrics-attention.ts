import type { MetricGroup, TeacherMetricsSummary } from "./metrics-types.js";

const REGULAR_PHASES = ["BLOCK_ONE", "BLOCK_TWO"] as const;
type Phase = (typeof REGULAR_PHASES)[number];

/** Students of one class and book without any grade in a phase their classmates already have. */
export type MissingGrades = {
  classId: string;
  stageId: string;
  stageName: string;
  phase: Phase;
  studentIds: string[];
};
export type TeacherAttention = {
  /** Elapsed lessons whose attendance nobody confirmed, oldest first. */
  calls: { classId: string; lessons: { sessionId: string; date: string }[] }[];
  /** Students whose health level asks for follow-up, lowest score first. */
  students: {
    id: string;
    classIds: string[];
    score: number;
    level: "ATTENTION" | "PRIORITY";
    unaccompanied: number;
  }[];
  /** Occurrences still open and without an intervention for the student, newest first. */
  occurrenceIds: string[];
  missingGrades: MissingGrades[];
};

/**
 * Presence is read from the student's whole book record, not from the grades attributed to this
 * teacher: a grade given before a transfer is not missing. A phase nobody has yet is not due.
 */
export function missingGrades(classes: MetricGroup[], today: Date): MissingGrades[] {
  return classes.flatMap((group) =>
    currentBooks(group, today).flatMap(({ id, name, students }) =>
      REGULAR_PHASES.map((phase) => ({
        classId: group.id,
        stageId: id,
        stageName: name,
        phase,
        studentIds: studentsWithout(phase, students),
      })).filter((row) => row.studentIds.length > 0 && row.studentIds.length < students.size),
    ),
  );
}

type Book = { id: string; name: string; students: Map<string, Set<string>> };

/** The phases each student already has a grade in, by the book they are studying now. */
function currentBooks(group: MetricGroup, today: Date): Book[] {
  const books = new Map<string, Book>();
  for (const { studentId, progressRecords } of group.enrollments) {
    for (const { stage, endDate, assessment } of progressRecords) {
      if (endDate && endDate <= today) continue;
      const book = books.get(stage.id) ?? { ...stage, students: new Map() };
      const grades = assessment && !assessment.deletedAt ? assessment.grades : [];
      book.students.set(studentId, new Set(grades.map((grade) => grade.phase)));
      books.set(stage.id, book);
    }
  }
  return [...books.values()];
}

function studentsWithout(phase: Phase, students: Book["students"]): string[] {
  return [...students].flatMap(([id, phases]) => (phases.has(phase) ? [] : [id]));
}

/** Everything waiting for someone in the current cohort, from the same evidence as the metrics. */
export function teacherAttention(
  summary: Pick<TeacherMetricsSummary, "classes" | "students" | "occurrences">,
  missing: MissingGrades[],
): TeacherAttention {
  const loose = summary.occurrences.filter((row) => row.status !== "CLOSED" && !row.accompanied);
  return {
    calls: summary.classes.flatMap((row) => {
      const lessons = row.lessons
        .filter((lesson) => !lesson.confirmed)
        .map(({ sessionId, date }) => ({ sessionId, date }));
      return lessons.length > 0 ? [{ classId: row.id, lessons }] : [];
    }),
    students: summary.students
      .flatMap(({ id, score, level }) =>
        score !== null && (level === "ATTENTION" || level === "PRIORITY")
          ? [
              {
                id,
                classIds: summary.classes
                  .filter((row) => row.studentIds.includes(id))
                  .map((row) => row.id),
                score,
                level,
                unaccompanied: loose.filter((row) => row.studentId === id).length,
              },
            ]
          : [],
      )
      .toSorted((left, right) => left.score - right.score || left.id.localeCompare(right.id)),
    occurrenceIds: loose.map((row) => row.id),
    missingGrades: missing,
  };
}
