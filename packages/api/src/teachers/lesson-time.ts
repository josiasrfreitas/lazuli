import { sessionEndInstant } from "@lazuli/domain";

type Lesson = { date: Date | string; startTime: Date | string; endTime: Date | string };

/** The teacher page keeps a lesson visible until its end. */
export function isUnfinishedLesson(lesson: Pick<Lesson, "date" | "endTime">, now: Date): boolean {
  return sessionEndInstant(lesson) > now;
}

/** A lesson starting now is already in progress. */
export function isFutureLesson(lesson: Pick<Lesson, "date" | "startTime">, now: Date): boolean {
  return sessionEndInstant({ date: lesson.date, endTime: lesson.startTime }) > now;
}
