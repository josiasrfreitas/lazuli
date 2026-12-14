/**
 * Fictitious enrollment data for the chat spike (issue #365, phase 2). Nothing here reads the
 * database: counts and rows are derived from the month key, so a period always gives the same
 * answer. It stands in for the read catalog of phase 3 and is deleted with it.
 */

const FIRST_MONTH = "2024-01";
const MAX_MONTHS = 36;
const MONTHS_PER_YEAR = 12;
const MONTH_KEY = /^\d{4}-(?:0[1-9]|1[0-2])$/u;
/** School calendar shape, January to December: intake peaks in January/February and August. */
const SEASONAL_BASE = "22 18 9 6 5 4 8 17 9 6 4 3".split(" ").map(Number);
const NOISE_SPAN = 5;
const HASH_SEED = 17;
const HASH_FACTOR = 31;
const HASH_MODULUS = 9973;
const DAYS_IN_SHORTEST_MONTH = 28;
const FIRST_NAMES = ["Fulano", "Beltrana", "Sicrano", "Fulana", "Beltrano", "Sicrana"];
const CLASSES = ["Turma Fictícia A", "Turma Fictícia B", "Turma Fictícia C"];

export type FictitiousEnrollmentRow = {
  id: string;
  studentName: string;
  className: string;
  enrolledOn: string;
};

export type FictitiousEnrollmentMonth = { month: string; enrollments: number };

export type FictitiousEnrollments = {
  fictitious: true;
  startMonth: string;
  endMonth: string;
  months: FictitiousEnrollmentMonth[];
  total: number;
  /** Row-level detail for the interface only; the model never receives it. */
  rows: FictitiousEnrollmentRow[];
};

/** What the model is allowed to see: the monthly aggregate, without any row. */
export type FictitiousEnrollmentAggregate = Omit<
  FictitiousEnrollments,
  "rows" | "months" | "total"
> &
  Partial<Pick<FictitiousEnrollments, "months" | "total">>;

export class FictitiousEnrollmentPeriodError extends Error {}

/**
 * Enrollments per month between two `YYYY-MM` keys, inclusive. Months before the fictitious
 * history starts or after `currentMonth` have no data, so a period entirely outside it is empty.
 */
export function fictitiousEnrollments(input: {
  startMonth: string;
  endMonth: string;
  currentMonth: string;
}): FictitiousEnrollments {
  const { startMonth, endMonth, currentMonth } = input;
  if (!MONTH_KEY.test(startMonth) || !MONTH_KEY.test(endMonth))
    throw new FictitiousEnrollmentPeriodError("O período deve usar meses no formato AAAA-MM.");
  if (startMonth > endMonth)
    throw new FictitiousEnrollmentPeriodError("O mês inicial deve ser anterior ao mês final.");
  const requested = monthsBetween(startMonth, endMonth);
  if (requested.length > MAX_MONTHS)
    throw new FictitiousEnrollmentPeriodError(`O período máximo é de ${MAX_MONTHS} meses.`);

  const months = requested
    .filter((month) => month >= FIRST_MONTH && month <= currentMonth)
    .map((month) => ({ month, enrollments: enrollmentCount(month) }));
  const rows = months.flatMap(({ month, enrollments }) =>
    Array.from({ length: enrollments }, (_unused, index) => enrollmentRow(month, index)),
  );
  return {
    fictitious: true,
    startMonth,
    endMonth,
    months,
    total: rows.length,
    rows,
  };
}

const MIN_GROUP_SIZE = 5;
const MAX_GROUPS = 50;
export function enrollmentAggregate(result: FictitiousEnrollments): FictitiousEnrollmentAggregate {
  return {
    fictitious: true,
    startMonth: result.startMonth,
    endMonth: result.endMonth,
    ...(result.months.length <= MAX_GROUPS &&
    result.months.every((group) => group.enrollments >= MIN_GROUP_SIZE)
      ? {
          months: result.months.map(({ month, enrollments }) => ({ month, enrollments })),
          total: result.total,
        }
      : {}),
  };
}

function monthsBetween(startMonth: string, endMonth: string): string[] {
  const months: string[] = [];
  let [year, month] = monthParts(startMonth);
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

function monthParts(month: string): [number, number] {
  const [year, monthNumber] = month.split("-").map(Number);
  return [year!, monthNumber!];
}

function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

function monthHash(month: string): number {
  let hash = HASH_SEED;
  for (const character of month)
    hash = (hash * HASH_FACTOR + character.codePointAt(0)!) % HASH_MODULUS;
  return hash;
}

function enrollmentCount(month: string): number {
  const [, monthNumber] = monthParts(month);
  return SEASONAL_BASE[monthNumber - 1]! + (monthHash(month) % NOISE_SPAN);
}

function enrollmentRow(month: string, index: number): FictitiousEnrollmentRow {
  const seed = monthHash(month) + index;
  const number = String(index + 1).padStart(2, "0");
  const day = String((seed % DAYS_IN_SHORTEST_MONTH) + 1).padStart(2, "0");
  return {
    id: `ficticio-${month}-${number}`,
    studentName: `${FIRST_NAMES[seed % FIRST_NAMES.length]!} de Teste ${month.replace("-", "")}${number}`,
    className: CLASSES[seed % CLASSES.length]!,
    enrolledOn: `${month}-${day}`,
  };
}
