/*
 * The pure rules of the money charts (issue #365): a rolling window that crosses the year, the
 * month in progress kept apart from the closed ones, and what counts as a month without records.
 * Every amount is in cents; every month is a civil `YYYY-MM` in America/Sao_Paulo.
 */

const MONTHS_PER_YEAR = 12;
const TWO_YEARS = 24;
const YEAR_LENGTH = 4;
const MONTH_LENGTH = 7;

export const PERIODS = [MONTHS_PER_YEAR, TWO_YEARS] as const;
export type PeriodMonths = (typeof PERIODS)[number];

export function periodFrom(value: string | null): PeriodMonths {
  return PERIODS.find((months) => String(months) === value) ?? PERIODS[0];
}

/** The last `count` months up to the one of `today`, oldest first. */
export function rollingMonths(today: string, count: number): string[] {
  const year = Number(today.slice(0, YEAR_LENGTH));
  const month = Number(today.slice(YEAR_LENGTH + 1, MONTH_LENGTH));
  const last = year * MONTHS_PER_YEAR + month - 1;
  return Array.from({ length: count }, (_unused, index) => {
    const at = last - (count - 1 - index);
    return `${Math.floor(at / MONTHS_PER_YEAR)}-${String((at % MONTHS_PER_YEAR) + 1).padStart(2, "0")}`;
  });
}

export type MonthRange = { from: string; to: string };

/** First and last civil day of a month, as the lists' date filters take them. */
export function daysOf(month: string): MonthRange {
  const [year = 0, number = 1] = month.split("-").map(Number);
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

/** A month of the school's money, as `finance.moneySeries` returns it. */
type SeriesMonth = {
  month: string;
  expectedCents: number;
  receivedCents: number;
  paidCents: number;
  /** False when nothing was recorded, which is unknown and not zero. */
  hasExpenses: boolean;
  hasRevenue: boolean;
};

export type MoneyMonth = SeriesMonth & { partial: boolean };

/**
 * The closed months and then the one in progress. Months before the school's first record are left
 * out, so a school that started in May does not open with a flat line at zero.
 */
export function moneyMonths({
  closed,
  current,
}: {
  closed: readonly SeriesMonth[];
  current: SeriesMonth;
}): MoneyMonth[] {
  const rows = [
    ...closed.map((row) => ({ ...row, partial: false })),
    { ...current, partial: true },
  ];
  const first = rows.findIndex((row) => row.hasRevenue || row.hasExpenses);
  return first === -1 ? [] : rows.slice(first);
}

/** A closed month's value, or the month in progress in a series of its own: never one line. */
export type SplitPoint = { month: string; closed: number | null; partial: number | null };

export function splitPartial(
  rows: readonly MoneyMonth[],
  value: (row: MoneyMonth) => number | null,
): SplitPoint[] {
  return rows.map((row) => ({
    month: row.month,
    closed: row.partial ? null : value(row),
    partial: row.partial ? value(row) : null,
  }));
}

export const receivedCents = (row: MoneyMonth): number | null =>
  row.hasRevenue ? row.receivedCents : null;

export const paidCents = (row: MoneyMonth): number | null =>
  row.hasExpenses ? row.paidCents : null;

/** Received minus paid; null where no expense was recorded, which is unknown and not a profit. */
export const resultCents = (row: MoneyMonth): number | null =>
  row.hasExpenses ? row.receivedCents - row.paidCents : null;

export type ClosedTotal = { cents: number; months: number };

/** The closed months that have a value added up, and how many they are. */
export function closedTotal(
  rows: readonly MoneyMonth[],
  value: (row: MoneyMonth) => number | null,
): ClosedTotal {
  const known = rows.flatMap((row) => {
    const cents = row.partial ? null : value(row);
    return cents === null ? [] : [cents];
  });
  return { cents: known.reduce((sum, cents) => sum + cents, 0), months: known.length };
}

/** The change over the same days of the previous month; null when there is nothing to compare. */
export function changeOver(current: number, previous: number | null): number | null {
  return previous === null || previous <= 0 ? null : current / previous - 1;
}

export type Rank = { key: string; label: string; cents: number };

/** The largest entries and one last line adding up the others, so the total stays whole. */
export function topWithRest(
  rows: readonly Rank[],
  { limit, rest }: { limit: number; rest: string },
): Rank[] {
  const ordered = rows.toSorted((left, right) => right.cents - left.cents);
  if (ordered.length <= limit) return ordered;
  const others = ordered.slice(limit - 1);
  const cents = others.reduce((sum, row) => sum + row.cents, 0);
  return [...ordered.slice(0, limit - 1), { key: "rest", label: rest, cents }];
}

export type Debtor = { id: string; name: string; cents: number; count: number; days: number };
type Overdue = {
  payer: { id: string; name: string };
  dueDate: string;
  ledger: { collectibleRemainingCents: number };
};

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/** Overdue installments added up by payer, largest balance first. */
export function debtors(rows: readonly Overdue[], today: string): Debtor[] {
  const byPayer = new Map<string, Debtor>();
  for (const { payer, dueDate, ledger } of rows) {
    const found = byPayer.get(payer.id);
    byPayer.set(payer.id, {
      ...payer,
      cents: (found?.cents ?? 0) + ledger.collectibleRemainingCents,
      count: (found?.count ?? 0) + 1,
      days: Math.max(found?.days ?? 0, daysBetween(dueDate, today)),
    });
  }
  return [...byPayer.values()].toSorted(
    (left, right) =>
      right.cents - left.cents ||
      left.name.localeCompare(right.name, "pt-BR") ||
      left.id.localeCompare(right.id, "pt-BR"),
  );
}

/** The due dates of an overdue band, `from` to `to` days past due (`to` null: no limit). */
export function overdueDates(
  today: string,
  { from, to }: { from: number; to: number | null },
): { from: string | null; to: string } {
  const before = (days: number): string =>
    new Date(Date.parse(today) - days * DAY_MS).toISOString().slice(0, today.length);
  return { from: to === null ? null : before(to), to: before(from) };
}

const LATE = /em atraso$/u;

/** What is already late of the bills to pay; the late bands of `payablesPosition` do not overlap. */
export function latePayables(rows: readonly { band: string; openCents: number }[]): number {
  return rows.filter((row) => LATE.test(row.band)).reduce((sum, row) => sum + row.openCents, 0);
}

const DECIMAL = 10;
const HALF_DECIMAL = 5;
const AXIS_STEPS = [1, 2, HALF_DECIMAL, DECIMAL] as const;
const AXIS_PARTS = 3;

/**
 * The marks of an axis that crosses zero, whole and equally spaced ("10 mil", never "11,5 mil"):
 * the smallest round step that covers the values in about three parts.
 */
export function balanceTicks(values: readonly number[]): number[] {
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  if (low === high) return [0];
  const rough = (high - low) / AXIS_PARTS;
  const unit = DECIMAL ** Math.floor(Math.log10(rough));
  const step = AXIS_STEPS.map((size) => size * unit).find((size) => size >= rough)!;
  const last = Math.ceil(high / step);
  const ticks: number[] = [];
  for (let mark = Math.floor(low / step); mark <= last; mark += 1) ticks.push(mark * step);
  return ticks;
}
