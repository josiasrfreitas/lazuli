const PERCENT = 100;
const RATE_DECIMALS = 10_000;
const DAYS_PER_INTEREST_MONTH = 30;

export type ManualInterestRate = {
  /** Percentage of the open balance, rounded to four decimals. */
  pct: number;
  /** The same percentage spread over 30-day months; null when nothing is overdue. */
  monthlyPct: number | null;
};

function roundRate(value: number): number {
  return Math.round(value * RATE_DECIMALS) / RATE_DECIMALS;
}

/** The rate an interest amount typed at the counter stands for over the open balance. */
export function manualInterestRate(input: {
  interestCents: number;
  basisCents: number;
  overdueDays: number;
}): ManualInterestRate | null {
  if (input.basisCents <= 0 || input.interestCents < 0) return null;
  const pct = (input.interestCents / input.basisCents) * PERCENT;
  return {
    pct: roundRate(pct),
    monthlyPct:
      input.overdueDays > 0 ? roundRate((pct / input.overdueDays) * DAYS_PER_INTEREST_MONTH) : null,
  };
}

/** The interest amount a percentage of the open balance stands for, in whole cents. */
export function manualInterestCents(input: { pct: number; basisCents: number }): number {
  if (input.basisCents <= 0 || input.pct <= 0) return 0;
  return Math.round((input.basisCents * input.pct) / PERCENT);
}
