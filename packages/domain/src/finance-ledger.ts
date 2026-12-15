import { saoPauloDateOnly } from "./session-time.js";

export type InstallmentDisplayStatus =
  | "WAIVED"
  | "PAID"
  | "OVERDUE"
  | "DUE_THIS_MONTH"
  | "UPCOMING";

export type OrderDisplayStatus = "CANCELLED" | "COMPLETED" | "ACTIVE";

export type OverdueAgeBucket = "DAYS_1_TO_7" | "DAYS_8_TO_29" | "DAYS_30_PLUS";

type DateInput = Date | string;
type NullableDateInput = DateInput | null;
type AmountFact = { amountCents: number };

/**
 * Whether an installment can enter an agreement: overdue, with something still to collect. The
 * treatment list on the server filters by this same rule, so a screen that offers "negociar" for
 * anything else opens an empty form.
 */
export function isNegotiableInstallment(installment: {
  status: InstallmentDisplayStatus;
  collectibleBalanceCents: number;
}): boolean {
  return installment.status === "OVERDUE" && installment.collectibleBalanceCents > 0;
}

export type DeriveInstallmentLedgerInput = {
  amountCents: number;
  dueDate: DateInput;
  waivedAt: NullableDateInput;
  orderCancelledAt: NullableDateInput;
  adjustments: AmountFact[];
  allocations: AmountFact[];
  now: Date;
};

export type InstallmentLedger = {
  paidAmountCents: number;
  currentExpectedCents: number;
  rawRemainingCents: number;
  collectibleRemainingCents: number;
  status: InstallmentDisplayStatus;
  overdueDays: number;
  ageBucket: OverdueAgeBucket | null;
};

export type DeriveOrderLedgerInput = {
  cancelledAt: NullableDateInput;
  installments: Array<{
    amountCents: number;
    dueDate: DateInput;
    waivedAt: NullableDateInput;
    adjustments: AmountFact[];
    allocations: AmountFact[];
  }>;
  now: Date;
};

export type OrderLedger = {
  openBalanceCents: number;
  status: OrderDisplayStatus;
};

export type DerivePaymentEntryRemainderInput = {
  amountCents: number;
  allocations: AmountFact[];
};

export type PaymentEntryRemainder = {
  unallocatedRemainderCents: number;
};

const DATE_ONLY_LENGTH = 10;
const YEAR_START_INDEX = 0;
const YEAR_END_INDEX = 4;
const MONTH_START_INDEX = 5;
const MONTH_END_INDEX = 7;
const DATE_DAY_START_INDEX = 8;
const MONTH_INDEX_OFFSET = 1;
const HOURS_PER_DAY = 24;
const MINUTES_PER_HOUR = 60;
const SECONDS_PER_MINUTE = 60;
const MILLISECONDS_PER_SECOND = 1000;
const MILLISECONDS_PER_DAY =
  HOURS_PER_DAY * MINUTES_PER_HOUR * SECONDS_PER_MINUTE * MILLISECONDS_PER_SECOND;
const ONE_WEEK_DAYS = 7;
const THIRTY_DAY_BUCKET_START = 30;

export function deriveInstallmentLedger(input: DeriveInstallmentLedgerInput): InstallmentLedger {
  return deriveInstallmentLedgerOnDate(input, saoPauloDateOnly(input.now));
}

/** One business date for all installments; callers keep supplying the authoritative instant. */
export function deriveInstallmentLedgers(input: {
  installments: Array<Omit<DeriveInstallmentLedgerInput, "now">>;
  now: Date;
}): InstallmentLedger[] {
  if (input.installments.length === 0) return [];
  const currentSaoPauloDate = saoPauloDateOnly(input.now);
  return input.installments.map((installment) =>
    deriveInstallmentLedgerOnDate(installment, currentSaoPauloDate),
  );
}

function deriveInstallmentLedgerOnDate(
  input: Omit<DeriveInstallmentLedgerInput, "now">,
  currentSaoPauloDate: string,
): InstallmentLedger {
  const paidAmountCents = sumAmounts(input.allocations);
  const currentExpectedCents = input.amountCents + sumAmounts(input.adjustments);
  const rawRemainingCents = currentExpectedCents - paidAmountCents;
  const isWaived = input.waivedAt !== null;
  const orderIsCancelled = input.orderCancelledAt !== null;
  const collectibleRemainingCents =
    isWaived || orderIsCancelled ? 0 : Math.max(rawRemainingCents, 0);
  const dueDate = toDateOnly(input.dueDate);
  const overdueDays = Math.max(calendarDayDifference(currentSaoPauloDate, dueDate), 0);

  return {
    paidAmountCents,
    currentExpectedCents,
    rawRemainingCents,
    collectibleRemainingCents,
    status: deriveInstallmentStatus({
      isWaived,
      paidAmountCents,
      currentExpectedCents,
      overdueDays,
      dueDate,
      currentSaoPauloDate,
    }),
    overdueDays,
    ageBucket: deriveAgeBucket(overdueDays),
  };
}

export function deriveOrderLedger(input: DeriveOrderLedgerInput): OrderLedger {
  if (input.cancelledAt !== null) {
    return { openBalanceCents: 0, status: "CANCELLED" };
  }

  let openBalanceCents = 0;
  for (const installment of input.installments) {
    const ledger = deriveInstallmentLedger({
      ...installment,
      orderCancelledAt: input.cancelledAt,
      now: input.now,
    });

    openBalanceCents += ledger.collectibleRemainingCents;
  }

  return {
    openBalanceCents,
    status: openBalanceCents === 0 ? "COMPLETED" : "ACTIVE",
  };
}

export function derivePaymentEntryRemainder(
  input: DerivePaymentEntryRemainderInput,
): PaymentEntryRemainder {
  return {
    unallocatedRemainderCents: input.amountCents - sumAmounts(input.allocations),
  };
}

function deriveInstallmentStatus(input: {
  isWaived: boolean;
  paidAmountCents: number;
  currentExpectedCents: number;
  overdueDays: number;
  dueDate: string;
  currentSaoPauloDate: string;
}): InstallmentDisplayStatus {
  if (input.isWaived) {
    return "WAIVED";
  }

  if (input.paidAmountCents >= input.currentExpectedCents) {
    return "PAID";
  }

  if (input.overdueDays > 0) {
    return "OVERDUE";
  }

  if (sameYearMonth(input.dueDate, input.currentSaoPauloDate)) {
    return "DUE_THIS_MONTH";
  }

  return "UPCOMING";
}

function deriveAgeBucket(overdueDays: number): OverdueAgeBucket | null {
  if (overdueDays <= 0) {
    return null;
  }

  if (overdueDays <= ONE_WEEK_DAYS) {
    return "DAYS_1_TO_7";
  }

  if (overdueDays < THIRTY_DAY_BUCKET_START) {
    return "DAYS_8_TO_29";
  }

  return "DAYS_30_PLUS";
}

function sumAmounts(rows: AmountFact[]): number {
  return rows.reduce((total, row) => total + row.amountCents, 0);
}

function sameYearMonth(leftDate: string, rightDate: string): boolean {
  return leftDate.slice(YEAR_START_INDEX, MONTH_END_INDEX) === rightDate.slice(0, MONTH_END_INDEX);
}

function calendarDayDifference(laterDate: string, earlierDate: string): number {
  return (
    (dateOnlyUtcMilliseconds(laterDate) - dateOnlyUtcMilliseconds(earlierDate)) /
    MILLISECONDS_PER_DAY
  );
}

function dateOnlyUtcMilliseconds(value: string): number {
  const year = Number(value.slice(YEAR_START_INDEX, YEAR_END_INDEX));
  const monthIndex = Number(value.slice(MONTH_START_INDEX, MONTH_END_INDEX)) - MONTH_INDEX_OFFSET;
  const day = Number(value.slice(DATE_DAY_START_INDEX, DATE_ONLY_LENGTH));

  return Date.UTC(year, monthIndex, day);
}

function toDateOnly(value: DateInput): string {
  if (value instanceof Date) {
    return value.toISOString().slice(0, DATE_ONLY_LENGTH);
  }

  return value.slice(0, DATE_ONLY_LENGTH);
}
