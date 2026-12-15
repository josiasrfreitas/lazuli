import { minutesOf } from "./format";
import {
  absenceOf,
  hasNumbers,
  mean,
  pendingLessons,
  studentsOf,
  type Level,
  type Student,
  type Teacher,
} from "./model";

export type CardId = "health" | "records" | "absence" | "grades" | "load" | "occurrences";

/** Which questions already have an answer, and what unlocks each of the others. */
export function cardsFor(teacher: Teacher): { ready: CardId[]; waiting: CardId[] } {
  const students = studentsOf(teacher);
  const answered: Record<CardId, boolean> = {
    health: students.some((student) => student.score !== null),
    // Before the first confirmed call "Para resolver" already names every lesson.
    records: teacher.classes.some((row) => row.lessons.some((lesson) => lesson.confirmed)),
    absence: students.some((student) => student.held > 0),
    grades: students.some((student) => student.grade !== null),
    load: teacher.classes.length > 0,
    occurrences: teacher.occurrences.length > 0,
  };
  const order: CardId[] = ["health", "absence", "grades", "records", "load", "occurrences"];
  return {
    ready: order.filter((id) => answered[id]),
    waiting: order.filter((id) => !answered[id]),
  };
}

export const LEVELS: Level[] = ["HEALTHY", "ATTENTION", "PRIORITY", "INSUFFICIENT_DATA"];
export function levelCounts(students: Student[]): Record<Level, number> {
  const counts: Record<Level, number> = {
    HEALTHY: 0,
    ATTENTION: 0,
    PRIORITY: 0,
    INSUFFICIENT_DATA: 0,
  };
  for (const student of students) counts[student.level] += 1;
  return counts;
}

export function summaryOf(teacher: Teacher): {
  students: number;
  scored: number;
  score: number | null;
  graded: number;
  grade: number | null;
  units: [number | null, number | null];
  absence: number | null;
  due: number;
  confirmed: number;
  weekMinutes: number;
} {
  const students = studentsOf(teacher);
  const held = students.reduce((sum, student) => sum + student.held, 0);
  const lessons = teacher.classes.flatMap((row) => row.lessons);
  return {
    students: students.length,
    scored: students.filter((student) => student.score !== null).length,
    score: mean(students.map((student) => student.score)),
    graded: students.filter((student) => student.grade !== null).length,
    grade: mean(students.map((student) => student.grade)),
    units: [
      mean(students.map((student) => student.units[0])),
      mean(students.map((student) => student.units[1])),
    ],
    absence:
      held > 0 ? (students.reduce((sum, student) => sum + student.absent, 0) / held) * 100 : null,
    due: lessons.length,
    confirmed: lessons.length - teacher.classes.flatMap((row) => pendingLessons(row)).length,
    weekMinutes: teacher.classes
      .flatMap((row) => row.slots)
      .reduce((sum, slot) => sum + minutesOf(slot), 0),
  };
}

export function mostAbsent(teacher: Teacher, count: number): Student[] {
  return studentsOf(teacher)
    .filter((student) => student.absent > 0)
    .toSorted((left, right) => (absenceOf(right) ?? 0) - (absenceOf(left) ?? 0))
    .slice(0, count);
}

export function anyNumbers(teacher: Teacher): boolean {
  return teacher.classes.some((row) => hasNumbers(row));
}
