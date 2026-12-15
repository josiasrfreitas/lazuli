import { PASS } from "~/features/assessments/shared";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { ABSENCE_LIMIT, HEALTHY_FROM, needsFollowUp } from "./class-model";
import type { RecordClass, TeacherRecord } from "./format";

export type RecordStudent = TeacherRecord["students"][number];
export type StudentGroup = { row: RecordClass; students: RecordStudent[] };
export type StudentOrder = "name" | "score" | "grades" | "absence" | "pending";
export type Sorting = { order: StudentOrder; descending: boolean };

/** Why this student deserves a look, in words; empty when nothing stands out. */
export function reasonsToLook(student: RecordStudent, unaccompanied: number): string[] {
  const found: string[] = [];
  if ((student.attendance.percent ?? 0) > ABSENCE_LIMIT)
    found.push(formatMessage(copyPt.formatAbsencesAbove, ABSENCE_LIMIT));
  if (student.grades !== null && student.grades < PASS)
    found.push(formatMessage(copyPt.formatAverageBelow, PASS));
  if (unaccompanied > 0)
    found.push(
      formatMessage(
        unaccompanied === 1
          ? copyPt.formatIncidentWithoutIntervention
          : copyPt.formatIncidentsWithoutIntervention,
        unaccompanied,
      ),
    );
  if (found.length === 0 && needsFollowUp(student))
    found.push(formatMessage(copyPt.formatScoreBelow, HEALTHY_FROM));
  return found;
}

/** Open incidents without an intervention, by student. */
export function unaccompaniedByStudent(data: TeacherRecord): Map<string, number> {
  const ids = new Set(data.attention.occurrenceIds);
  const counts = new Map<string, number>();
  for (const { id, studentId } of data.occurrences)
    if (ids.has(id)) counts.set(studentId, (counts.get(studentId) ?? 0) + 1);
  return counts;
}

const normalized = (value: string): string =>
  value
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR");

export function matchingStudents(
  students: readonly RecordStudent[],
  { search, followUp }: { search: string; followUp: boolean },
): RecordStudent[] {
  const term = normalized(search.trim());
  return students.filter(
    (student) => normalized(student.name).includes(term) && (!followUp || needsFollowUp(student)),
  );
}

/** What was never measured follows the measured values, whatever the direction. */
export function sortedStudents(
  students: readonly RecordStudent[],
  { order, descending }: Sorting,
): RecordStudent[] {
  const sign = descending ? -1 : 1;
  return students.toSorted((left, right) => {
    const byName = left.name.localeCompare(right.name, "pt-BR");
    if (order === "name") return sign * byName;
    const [first, second] = [measure(left, order), measure(right, order)];
    if (first === null || second === null)
      return Number(first === null) - Number(second === null) || byName;
    return sign * (first - second) || byName;
  });
}

function measure(student: RecordStudent, order: Exclude<StudentOrder, "name">): number | null {
  if (order === "score") return student.score;
  if (order === "grades") return student.grades;
  return order === "absence" ? student.attendance.percent : student.pending;
}

/** Before any record the columns would be empty in every line. */
export const anyEvidence = (data: TeacherRecord): boolean =>
  data.students.some(
    (student) =>
      student.score !== null || student.grades !== null || student.attendance.percent !== null,
  );
