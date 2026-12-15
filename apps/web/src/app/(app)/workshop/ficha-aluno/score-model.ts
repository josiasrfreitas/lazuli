import { calculateStudentHealth, type StudentHealthIndicator } from "@lazuli/domain";
import { attendance, type Pedagogy } from "./pedagogy-model";

type StudentHealthResult = ReturnType<typeof calculateStudentHealth>;

/** The same fields `students.health` returns; the overview reads them too. */
export type Health = StudentHealthResult & {
  heldSessions: number;
  gradeCount: number;
  occurrenceCount: number;
  accompaniedOccurrences: number;
};

export function healthFor(data: Pedagogy): Health {
  const grades = data.grades
    .flatMap((grade) => [grade.unitOne, grade.unitTwo])
    .filter((value) => value !== null);
  const occurrences = data.followUp.filter((entry) => entry.kind === "occurrence");
  const facts = {
    heldSessions: data.lessons.length,
    occurrenceCount: occurrences.length,
    accompaniedOccurrences: occurrences.filter((row) =>
      data.followUp.some((entry) => entry.answers === row.title),
    ).length,
  };
  return {
    ...calculateStudentHealth({
      ...facts,
      attendancePercent: data.lessons.length > 0 ? attendance(data.lessons).rate : null,
      grades,
    }),
    ...facts,
    gradeCount: grades.length,
  };
}

export type ScorePart = {
  key: StudentHealthIndicator;
  /** The indicator's own grade, 0 to 100; null without data. */
  score: number | null;
  /** Its weight in the formula, before anything is redistributed. */
  weight: number;
  /** The most it can add to this score, whole points; the parts sum to 100. */
  max: number;
  /** What it takes away; the parts sum to 100 minus the score. */
  lost: number;
};

const FULL = 100;

/**
 * Splits a score into whole points that always add up to it. Each share is rounded down and the
 * points left go to the largest remainders, so no part is ever a full point away from its value.
 */
export function scoreParts({ score, indicators }: StudentHealthResult): ScorePart[] {
  const total = indicators.reduce((sum, row) => sum + (row.score === null ? 0 : row.weight), 0);
  const share = (weight: number): number => (total > 0 ? (weight * FULL) / total : 0);
  const max = wholePoints(
    indicators.map((row) => (row.score === null ? 0 : share(row.weight))),
    { target: total > 0 ? FULL : 0 },
  );
  const lost = wholePoints(
    indicators.map((row) =>
      row.score === null ? 0 : (share(row.weight) * (FULL - row.score)) / FULL,
    ),
    { target: score === null ? 0 : FULL - score, limits: max },
  );
  return indicators.map((row, index) => ({
    ...row,
    max: max[index] ?? 0,
    lost: lost[index] ?? 0,
  }));
}

function wholePoints(
  values: number[],
  { target, limits }: { target: number; limits?: number[] },
): number[] {
  const points = values.map((value) => Math.floor(value + 1e-9));
  const order = values
    .map((value, index) => ({ index, rest: value - (points[index] ?? 0) }))
    .filter(({ index }) => (points[index] ?? 0) < (limits?.[index] ?? FULL))
    .toSorted((left, right) => right.rest - left.rest);
  const missing = target - points.reduce((sum, value) => sum + value, 0);
  for (const { index } of order.slice(0, Math.max(0, missing)))
    points[index] = (points[index] ?? 0) + 1;
  return points;
}
