import { splitPrincipal } from "./installment-amounts.js";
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
const INITIAL_OPEN_MONTHS = 12;

function calendarMonthIndex(date: string): number {
  const [year, month] = date.split("-");
  return Number(year) * MONTHS_PER_YEAR + Number(month);
}

/** Every competence month in the inclusive term is owed, even if billed in the next month. */
export function monthlyExpenseCount({ startsOn, endsOn }: MonthlyExpenseTerm): number {
  return endsOn
    ? calendarMonthIndex(endsOn) - calendarMonthIndex(startsOn) + 1
    : INITIAL_OPEN_MONTHS;
}

export function monthlyExpenseOccurrences(input: {
  recurrence: MonthlyExpenseTerm;
  competence: string;
  dueDate: string;
  amountCents: number;
}): { amountCents: number; competence: string; dueDate: string }[] {
  return Array.from({ length: monthlyExpenseCount(input.recurrence) }, (_unused, month) => ({
    amountCents: input.amountCents,
    competence: addCalendarMonths(input.competence + "-01", month),
    dueDate: addCalendarMonths(input.dueDate, month),
  }));
}
