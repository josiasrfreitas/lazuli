/**
 * Fictitious monthly revenue for the chat spike (issue #365). Nothing here reads the database:
 * the amounts are derived from the month key, so a period always gives the same answer. It stands
 * in for a restricted read of the future catalog and is deleted with it.
 */

const FIRST_MONTH = "2024-01";
const MAX_MONTHS = 36;
const MONTHS_PER_YEAR = 12;
const MONTH_KEY = /^\d{4}-(?:0[1-9]|1[0-2])$/u;
const BASE_EXPECTED_CENTS = 18_000_000;
const EXPECTED_SPAN_CENTS = 4_000_000;
const MIN_RECEIVED_PERCENT = 82;
const RECEIVED_PERCENT_SPAN = 17;
const PERCENT = 100;
const HASH_SEED = 23;
const HASH_FACTOR = 37;
const HASH_MODULUS = 9973;

export type FictitiousRevenueMonth = {
  month: string;
  expectedCents: number;
  receivedCents: number;
};

export type FictitiousRevenue = {
  fictitious: true;
  startMonth: string;
  endMonth: string;
  months: FictitiousRevenueMonth[];
  expectedCents: number;
  receivedCents: number;
};

export class FictitiousRevenuePeriodError extends Error {}

/**
 * Expected and received revenue per month between two `YYYY-MM` keys, inclusive. Months before the
 * fictitious history starts or after `currentMonth` have no data.
 */
export function fictitiousRevenue(input: {
  startMonth: string;
  endMonth: string;
  currentMonth: string;
}): FictitiousRevenue {
  const { startMonth, endMonth, currentMonth } = input;
  if (!MONTH_KEY.test(startMonth) || !MONTH_KEY.test(endMonth))
    throw new FictitiousRevenuePeriodError("O período deve usar meses no formato AAAA-MM.");
  if (startMonth > endMonth)
    throw new FictitiousRevenuePeriodError("O mês inicial deve ser anterior ao mês final.");
  const requested = monthsBetween(startMonth, endMonth);
  if (requested.length > MAX_MONTHS)
    throw new FictitiousRevenuePeriodError(`O período máximo é de ${MAX_MONTHS} meses.`);

  const months = requested
    .filter((month) => month >= FIRST_MONTH && month <= currentMonth)
    .map((month) => revenueMonth(month));
  return {
    fictitious: true,
    startMonth,
    endMonth,
    months,
    expectedCents: months.reduce((total, month) => total + month.expectedCents, 0),
    receivedCents: months.reduce((total, month) => total + month.receivedCents, 0),
  };
}

function monthsBetween(startMonth: string, endMonth: string): string[] {
  const months: string[] = [];
  let [year = 0, month = 1] = startMonth.split("-").map(Number);
  while (monthKey(year, month) <= endMonth) {
    months.push(monthKey(year, month));
    month += 1;
    if (month > MONTHS_PER_YEAR) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

function monthHash(month: string): number {
  let hash = HASH_SEED;
  for (const character of month)
    hash = (hash * HASH_FACTOR + (character.codePointAt(0) ?? 0)) % HASH_MODULUS;
  return hash;
}

function revenueMonth(month: string): FictitiousRevenueMonth {
  const hash = monthHash(month);
  const expectedCents = BASE_EXPECTED_CENTS + (hash % EXPECTED_SPAN_CENTS);
  const receivedPercent = MIN_RECEIVED_PERCENT + (hash % RECEIVED_PERCENT_SPAN);
  return {
    month,
    expectedCents,
    receivedCents: Math.round((expectedCents * receivedPercent) / PERCENT),
  };
}
