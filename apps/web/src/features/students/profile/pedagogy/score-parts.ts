import type { StudentHealthIndicator } from "@lazuli/domain";

type ScoreIndicator = { key: StudentHealthIndicator; weight: number; score: number | null };
export type ScorePart = ScoreIndicator & {
  /** The most it can add to this score, in whole points; the parts sum to 100. */
  max: number;
  /** What it takes away, in whole points; the parts sum to 100 minus the score. */
  lost: number;
};

const FULL = 100;
const ROUNDING = 1e-9;

/**
 * Splits a score into whole points that always add up to it. Each share is rounded down and the
 * points left go to the largest remainders, so no part is ever a full point away from its value.
 */
export function scoreParts({
  score,
  indicators,
}: {
  score: number | null;
  indicators: readonly ScoreIndicator[];
}): ScorePart[] {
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

/** The indicator that takes the most points away, when any does. */
export function heaviestLoss(parts: readonly ScorePart[]): ScorePart | undefined {
  const [first] = parts.toSorted((left, right) => right.lost - left.lost);
  return first && first.lost > 0 ? first : undefined;
}

function wholePoints(
  values: number[],
  { target, limits }: { target: number; limits?: number[] },
): number[] {
  const floors = values.map((value) => Math.floor(value + ROUNDING));
  const missing = target - floors.reduce((sum, value) => sum + value, 0);
  const raised = new Set(
    values
      .map((value, index) => ({ index, rest: value - (floors[index] ?? 0) }))
      .filter(({ index }) => (floors[index] ?? 0) < (limits?.[index] ?? FULL))
      .toSorted((left, right) => right.rest - left.rest)
      .slice(0, Math.max(0, missing))
      .map(({ index }) => index),
  );
  return floors.map((value, index) => value + (raised.has(index) ? 1 : 0));
}
