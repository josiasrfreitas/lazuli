import { splitPrincipal } from "./installment-amounts.js";

export type MonthlyContractTerms = {
  startsOn: string;
  endsOn?: string | undefined;
  durationMonths: number;
  installmentCount?: number | undefined;
  firstDueDate: string;
  /** The agreed day when the first month is too short for it, such as 31 with a first due on 28/02. */
  dueDay?: number | undefined;
  monthlyAmountCents: number;
  /** Legacy field name: reference amount used to suggest tuition and calculate its floor. */
  tuitionCeilingCents: number;
  maximumDiscountPct: number;
  punctualityDiscountPct: number;
  scholarshipPct?: number | undefined;
  /** Planned due dates of the books sold with the contract. */
  bookDueDates?: readonly string[] | undefined;
};

/** A commercial condition worth reviewing. It never blocks the contract. */
export type ContractWarning = {
  code:
    | "INSTALLMENTS_EXCEED_DURATION"
    | "ABOVE_PRICE_CEILING"
    | "BELOW_DISCOUNT_FLOOR"
    | "BOOK_DUE_OUTSIDE_TERM";
  message: string;
};

const MAX_INSTALLMENT_COUNT = 120;
const PERCENT_UNITS = 1_000_000;
const PERCENT_TO_UNITS = 10_000;
const YEAR_END = 4;
const MONTH_START = 5;
const MONTH_END = 7;
const DAY_START = 8;
const DAY_END = 10;
const MONTHS_PER_YEAR = 12;
const ONE_BASED_MONTH = 1;
const MAX_PERSISTED_AMOUNT_CENTS = 2_147_483_647;
const PERCENT_BASE = 100;

export function addCalendarMonths(value: string, months: number): string {
  const sourceYear = Number(value.slice(0, YEAR_END));
  const sourceMonth = Number(value.slice(MONTH_START, MONTH_END));
  const sourceDay = Number(value.slice(DAY_START, DAY_END));
  const monthIndex = sourceYear * MONTHS_PER_YEAR + sourceMonth - ONE_BASED_MONTH + months;
  const year = Math.floor(monthIndex / MONTHS_PER_YEAR);
  const month = (monthIndex % MONTHS_PER_YEAR) + ONE_BASED_MONTH;
  const monthEnd = new Date(0);
  monthEnd.setUTCFullYear(year, month, 0);
  const lastDay = monthEnd.getUTCDate();
  return `${String(year).padStart(YEAR_END, "0")}-${String(month).padStart(2, "0")}-${String(Math.min(sourceDay, lastDay)).padStart(2, "0")}`;
}

/**
 * One installment a month on the day of the first one. An agreed day the first month does not have
 * comes back in the longer ones: 28/02, 31/03, 30/04.
 */
export function monthlyDueDate(
  firstDueDate: string,
  { index, dueDay }: { index: number; dueDay?: number | undefined },
): string {
  if (dueDay === undefined) return addCalendarMonths(firstDueDate, index);
  const month = Number(firstDueDate.slice(MONTH_START, MONTH_END)) - ONE_BASED_MONTH;
  // January holds every day, so counting from it never loses the agreed one.
  const january = `${firstDueDate.slice(0, YEAR_END)}-01-${String(dueDay).padStart(2, "0")}`;
  return addCalendarMonths(january, month + index);
}

/** The agreed day, when it is later than what the month of the first due date could hold. */
export function shortenedDueDay(firstDueDate: string, agreedDay: number): number | undefined {
  const day = Number(firstDueDate.slice(DAY_START, DAY_END));
  return agreedDay > day &&
    monthlyDueDate(firstDueDate, { index: 0, dueDay: agreedDay }) === firstDueDate
    ? agreedDay
    : undefined;
}

const ISO_YEAR_END = 4;
const ISO_MONTH_START = 5;
const ISO_MONTH_END = 7;

/** Compare the actual calendar anniversaries, including short months and leap years. */
export function nearestContractUnits(
  { start, end }: { start: string; end: string },
  monthsPerUnit = 1,
): number {
  if (end <= start) return Number.NaN;
  const months =
    (Number(end.slice(0, ISO_YEAR_END)) - Number(start.slice(0, ISO_YEAR_END))) * MONTHS_PER_YEAR +
    Number(end.slice(ISO_MONTH_START, ISO_MONTH_END)) -
    Number(start.slice(ISO_MONTH_START, ISO_MONTH_END));
  const lower = addCalendarMonths(start, months) > end ? months - 1 : months;
  const before = Date.parse(addCalendarMonths(start, lower));
  const after = Date.parse(addCalendarMonths(start, lower + 1));
  const fraction = (Date.parse(end) - before) / (after - before);
  return Math.max(1, Math.round((lower + fraction) / monthsPerUnit));
}

/** Percentages have at most four decimal places. Integer units avoid float-cent drift. */
export function priceAfterDiscountCents(amountCents: number, discountPct: number): number {
  const discountUnits = BigInt(Math.round(discountPct * PERCENT_TO_UNITS));
  const numerator = BigInt(amountCents) * (BigInt(PERCENT_UNITS) - discountUnits);
  return Number((numerator + BigInt(PERCENT_UNITS / 2)) / BigInt(PERCENT_UNITS));
}

/** Discount is earned only when cumulative payments settle the on-time price by the due date. */
export function punctualityDiscountOnPayment(input: {
  nominalCents: number;
  discountPct: number;
  paidCents: number;
  incomingCents: number;
  dueDate: string;
  effectiveDate: string;
}): number {
  if (input.effectiveDate > input.dueDate) return 0;
  const discountedCents = priceAfterDiscountCents(input.nominalCents, input.discountPct);
  if (input.paidCents + input.incomingCents !== discountedCents) return 0;
  return input.nominalCents - discountedCents;
}

function persistiblePrincipalCents(durationMonths: number, monthlyAmountCents: number): number {
  const principalAmountCents = durationMonths * monthlyAmountCents;
  if (
    !Number.isSafeInteger(principalAmountCents) ||
    principalAmountCents < 1 ||
    principalAmountCents > MAX_PERSISTED_AMOUNT_CENTS
  ) {
    throw new Error("O total do contrato ultrapassa o limite permitido.");
  }
  return principalAmountCents;
}

export function previewMonthlyContract(terms: MonthlyContractTerms): {
  endsOn: string;
  chargedMonthlyCents: number;
  principalAmountCents: number;
  onTimeMonthlyCents: number;
  floorCents: number;
  installments: Array<{ sequenceNumber: number; amountCents: number; dueDate: string }>;
  warnings: ContractWarning[];
} {
  const installmentCount = terms.installmentCount ?? terms.durationMonths;
  assertInstallmentCount(installmentCount);
  // Validate the reference price before applying the separately agreed scholarship.
  persistiblePrincipalCents(terms.durationMonths, terms.monthlyAmountCents);
  const scholarshipPct = terms.scholarshipPct ?? 0;
  assertScholarshipPercent(scholarshipPct);
  const chargedMonthlyCents = priceAfterDiscountCents(terms.monthlyAmountCents, scholarshipPct);
  if (scholarshipPct < PERCENT_BASE && chargedMonthlyCents < 1) {
    throw new Error("A bolsa parcial deve manter uma mensalidade de pelo menos um centavo.");
  }
  const principalAmountCents = terms.durationMonths * chargedMonthlyCents;
  if (principalAmountCents > 0 && principalAmountCents < installmentCount)
    throw new Error("Cada parcela deve ter pelo menos um centavo.");
  const numerator =
    BigInt(terms.tuitionCeilingCents) *
    BigInt(PERCENT_UNITS - Math.round(terms.maximumDiscountPct * PERCENT_TO_UNITS));
  const floorCents = Number((numerator + BigInt(PERCENT_UNITS - 1)) / BigInt(PERCENT_UNITS));
  const onTimeMonthlyCents = priceAfterDiscountCents(
    chargedMonthlyCents,
    scholarshipPct > 0 ? 0 : terms.punctualityDiscountPct,
  );
  const endsOn = terms.endsOn ?? addCalendarMonths(terms.startsOn, terms.durationMonths);
  return {
    endsOn,
    chargedMonthlyCents,
    principalAmountCents,
    onTimeMonthlyCents,
    floorCents,
    installments: (principalAmountCents === 0
      ? []
      : splitPrincipal(principalAmountCents, installmentCount)
    ).map((amountCents, index) => ({
      sequenceNumber: index + 1,
      amountCents,
      dueDate: monthlyDueDate(terms.firstDueDate, { index, dueDay: terms.dueDay }),
    })),
    warnings: contractWarnings(terms, { installmentCount, floorCents, endsOn }),
  };
}

function contractWarnings(
  terms: MonthlyContractTerms,
  {
    installmentCount,
    floorCents,
    endsOn,
  }: { installmentCount: number; floorCents: number; endsOn: string },
): ContractWarning[] {
  const warnings: ContractWarning[] = [];
  if (installmentCount > terms.durationMonths)
    warnings.push({
      code: "INSTALLMENTS_EXCEED_DURATION",
      message: "Há mais parcelas do que meses de contrato.",
    });
  if (terms.monthlyAmountCents > terms.tuitionCeilingCents)
    warnings.push({
      code: "ABOVE_PRICE_CEILING",
      message: "A mensalidade está acima do valor de referência.",
    });
  if (terms.monthlyAmountCents < floorCents)
    warnings.push({
      code: "BELOW_DISCOUNT_FLOOR",
      message: "A mensalidade está abaixo do mínimo com o desconto máximo.",
    });
  if (terms.bookDueDates?.some((due) => due < terms.startsOn || due > endsOn))
    warnings.push({
      code: "BOOK_DUE_OUTSIDE_TERM",
      message: "Há vencimento de livro fora da vigência do contrato.",
    });
  return warnings;
}

function assertInstallmentCount(count: number): void {
  if (Number.isInteger(count) && count >= 1 && count <= MAX_INSTALLMENT_COUNT) return;
  throw new Error(`Informe uma quantidade inteira entre 1 e ${MAX_INSTALLMENT_COUNT} parcelas.`);
}

function assertScholarshipPercent(percent: number): void {
  if (Number.isFinite(percent) && percent >= 0 && percent <= PERCENT_BASE) return;
  throw new Error("Informe um percentual de bolsa entre 0 e 100.");
}
