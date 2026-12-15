import type { Prisma, TransactionClient } from "@lazuli/db";
import { readStudentHealthBatch } from "@lazuli/db/student-health-batch";
import { saoPauloDateOnly } from "@lazuli/domain";
import { usualTeacherOn } from "./responsibility.js";
import { mean, studentMean, absenceSummary } from "./metric-rules.js";
import { metricAttendance } from "./metrics-attendance.js";
import { readTeacher } from "./read.js";
import { readMetricGroups, readMetricOccurrences } from "./metrics-read.js";
import { collectMetricGrades } from "./metrics-grades.js";
import { readClassFacts } from "./metrics-classes.js";
import { missingGrades, teacherAttention } from "./metrics-attention.js";
import {
  summarizeMetricStudent,
  summarizeMetricBook,
  summarizeMetricClass,
  summarizeMetricOccurrence,
} from "./metrics-summary.js";
import type { TeacherMetricsSummary } from "./metrics-types.js";
const ISO_DATE_LENGTH = 10;
/** Current-cohort monitoring; the health aggregate is not a causal teacher rating. */
export async function teacherMetrics(
  database: TransactionClient,
  input: {
    teacherId: string;
    now: Date;
    /** Occurrence visibility for the reader; the administrative view passes none. */
    visibleOccurrences?: Prisma.PedagogicalOccurrenceWhereInput | undefined;
  },
): Promise<TeacherMetricsSummary> {
  await readTeacher(database, input.teacherId);
  const today = new Date(saoPauloDateOnly(input.now));
  const groups = await readMetricGroups(database, { teacherId: input.teacherId, today });
  const classes = groups.filter((group) => usualTeacherOn(group, today)?.id === input.teacherId);
  const students = new Map(
    classes.flatMap((group) =>
      group.enrollments.map((row) => [row.studentId, row.student.fullName] as const),
    ),
  );
  const from = firstDay(classes) ?? today;
  const [health, attendanceEvidence, occurrences, facts] = await Promise.all([
    readStudentHealthBatch({
      database,
      ids: [...students.keys()],
      now: input.now,
      visibleOccurrences: input.visibleOccurrences,
    }),
    metricAttendance(database, { classes, teacherId: input.teacherId, now: input.now }),
    readMetricOccurrences(database, {
      students,
      classes,
      from,
      today,
      visible: input.visibleOccurrences,
    }),
    readClassFacts(database, { classes, now: input.now }),
  ]);
  const byStudent = new Map(health.map((row) => [row.studentId, row]));
  const attendance = attendanceEvidence.students;
  const { gradeCandidates, books } = collectMetricGrades(classes, {
    today,
    teacherId: input.teacherId,
  });
  // An assessment linked to overlapping classes is not evidence of either teacher's work.
  const grades = [...gradeCandidates.values()].flatMap((rows) => (rows.length === 1 ? rows : []));
  const studentRows = [...students].map(([id, name]) =>
    summarizeMetricStudent({ id, name }, { byStudent, attendance, grades, occurrences }),
  );
  const evidence = { today, studentRows, grades, attendance, attendanceEvidence, facts };
  const classRows = classes.map((group) => summarizeMetricClass(group, evidence));
  const occurrenceRows = occurrences.map((row) => summarizeMetricOccurrence(row, students));
  return {
    from: from.toISOString().slice(0, ISO_DATE_LENGTH),
    through: saoPauloDateOnly(input.now),
    semesters: [...new Set(classes.map((row) => row.semester.name))],
    score: mean(studentRows.map((row) => row.score)),
    coveredStudents: studentRows.filter((row) => row.score !== null).length,
    studentCount: studentRows.length,
    assessedStudents: new Set(grades.map((row) => row.studentId)).size,
    gradeCount: grades.length,
    ambiguousGrades: [...gradeCandidates.values()].filter((rows) => rows.length > 1).length,
    grades: studentMean(grades),
    attendance: absenceSummary(attendance),
    calls: callTotals(attendanceEvidence.classes),
    students: studentRows,
    books: [...books.values()].map((book) => summarizeMetricBook(book, grades)),
    classes: classRows,
    occurrences: occurrenceRows,
    attention: teacherAttention(
      { classes: classRows, students: studentRows, occurrences: occurrenceRows },
      missingGrades(classes, today),
    ),
  };
}

function firstDay(classes: { semester: { startDate: Date } }[]): Date | null {
  return classes.length > 0
    ? new Date(Math.min(...classes.map((row) => row.semester.startDate.getTime())))
    : null;
}

function callTotals(rows: { due: number; confirmed: number }[]): TeacherMetricsSummary["calls"] {
  const calls = { due: 0, confirmed: 0 };
  for (const row of rows) {
    calls.due += row.due;
    calls.confirmed += row.confirmed;
  }
  return calls;
}
