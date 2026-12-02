import { splitPrincipal } from "./installment-amounts.js";
import { saoPauloMonthDateOnlyUtcBounds } from "./session-time.js";
import { addCalendarMonths } from "./monthly-contract.js";

export function expenseInstallments(input: {
  amountCents: number;
  installmentCount: number;
  dueDate: string;
}): { amountCents: number; dueDate: string }[] {
  return splitPrincipal(input.amountCents, input.installmentCount).map((amountCents, index) => ({
    amountCents,
    dueDate: addCalendarMonths(input.dueDate, index),
  }));
}

type MonthlyExpenseTerm = { startsOn: string; endsOn: string | null };

const MONTHS_PER_YEAR = 12;
const OPEN_FORECAST_MONTHS = 12;

function calendarMonthIndex(date: string): number {
  const [year, month] = date.split("-");
  return Number(year) * MONTHS_PER_YEAR + Number(month);
}

/** Every competence month in the inclusive term is owed, even if billed in the next month. */
export function monthlyExpenseCount({ startsOn, endsOn }: MonthlyExpenseTerm): number {
  return endsOn
    ? calendarMonthIndex(endsOn) - calendarMonthIndex(startsOn) + 1
    : OPEN_FORECAST_MONTHS;
}

export function monthlyExpenseForecastEnd(now: Date): string {
  const { startDateOnlyUtc } = saoPauloMonthDateOnlyUtcBounds(now);
  return addCalendarMonths(startDateOnlyUtc.toISOString(), OPEN_FORECAST_MONTHS - 1);
}

export function monthlyExpenseOccurrences(input: {
  recurrence: MonthlyExpenseTerm;
  afterCompetence?: string;
  competence: string;
  dueDate: string;
  amountCents: number;
}): { amountCents: number; competence: string; dueDate: string }[] {
  const firstMonth = input.afterCompetence
    ? calendarMonthIndex(input.afterCompetence) - calendarMonthIndex(input.competence) + 1
    : 0;
  const length = monthlyExpenseCount(input.recurrence) - firstMonth;
  return Array.from({ length }, (_unused, index) => ({
    amountCents: input.amountCents,
    competence: addCalendarMonths(input.competence + "-01", firstMonth + index),
    dueDate: addCalendarMonths(input.dueDate, firstMonth + index),
  }));
}
