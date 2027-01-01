import type { RouterOutputs } from "@lazuli/api";
import { materialDueDatesInPeriod, type ContractMaterialInput } from "@lazuli/validators";

import { formatDateOnlyBR } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { bookQuote } from "../book-agreement";
import { initialBookTerms } from "../book-receipt-terms";
import {
  hasCustomAmounts,
  MAX_SCHEDULE_LINES,
  plannedScheduleLine,
  scheduleIssue,
  scheduleView,
  withAmount,
  withLine,
  withLineCount,
  withoutAmounts,
  withPlannedMethod,
  type PaymentMethodOption,
  type ScheduleLine,
  type ScheduleLineView,
} from "../book-schedule-model";
import { installmentsLabel } from "../material-payment-label";

/**
 * The books of a contract that is still being written, one line per book. Every book becomes a
 * receivable at its nominal value: the method is only an intention and there is no card fee here.
 */
export type BookStage = RouterOutputs["finance"]["contractMaterialOptions"][number];
export type BookPrices = NonNullable<RouterOutputs["finance"]["readMaterialPrice"]>;
export type ContractBook = {
  stageId: string;
  /** Only older contracts hold a forecast. */
  acquisitionSemester: null;
  acquisition: ContractMaterialInput;
};

/** The contract dates a book has to fit in, as ISO dates. Empty while one is being typed. */
export type BookPeriod = { startsOn: string; endsOn: string; firstDueDate: string };

const YEAR_LENGTH = 4;

export function bookPrice(stage: BookStage, prices: BookPrices): number {
  return (stage.track.ageGroup === "CHILD" ? prices.child : prices.adult).cashCents;
}

export function newBook(stage: BookStage, prices: BookPrices): ContractBook {
  return {
    stageId: stage.id,
    acquisitionSemester: null,
    acquisition: {
      ...initialBookTerms(stage, prices),
      receivedMethod: undefined,
      schedule: [plannedScheduleLine],
    },
  };
}

/** The book of the chosen stage opens the list; without a stage the contract starts without books. */
export function suggestedBooks(
  stageId: string | null,
  { stages, prices }: { stages: readonly BookStage[]; prices: BookPrices | null },
): ContractBook[] {
  const stage = stages.find((item) => item.id === stageId);
  return stage && prices ? [newBook(stage, prices)] : [];
}

const scheduleOf = (book: ContractBook): ScheduleLine[] =>
  book.acquisition.schedule ?? [plannedScheduleLine];

function withTerms(book: ContractBook, patch: Partial<ContractMaterialInput>): ContractBook {
  return { ...book, acquisition: { ...book.acquisition, ...patch } };
}

/** Another book in the same line: its own price, with the dates already agreed. */
export function swapBook(
  book: ContractBook,
  { stage, prices }: { stage: BookStage; prices: BookPrices },
): ContractBook {
  const { firstDueDate, scholarshipPct, scholarshipAgreement } = book.acquisition;
  return withTerms(newBook(stage, prices), {
    ...(firstDueDate === undefined ? {} : { firstDueDate }),
    ...(scholarshipPct === undefined ? {} : { scholarshipPct, scholarshipAgreement }),
    schedule: withoutAmounts(scheduleOf(book)),
  });
}

/** A manual split no longer adds up after a new price or scholarship, so it goes back to even. */
export function withBookPrice(book: ContractBook, cents: number | null): ContractBook {
  return withTerms(book, {
    priceOverrideCents: cents ?? undefined,
    schedule: withoutAmounts(scheduleOf(book)),
  });
}

export function withBookScholarship(book: ContractBook, percent: number): ContractBook {
  return withTerms(book, {
    scholarshipPct: percent || undefined,
    scholarshipAgreement: percent ? book.acquisition.scholarshipAgreement : undefined,
    schedule: withoutAmounts(scheduleOf(book)),
  });
}

export function withBookReason(book: ContractBook, reason: string): ContractBook {
  return withTerms(book, { scholarshipAgreement: reason });
}

export function withInstallments(book: ContractBook, count: number): ContractBook {
  return withTerms(book, {
    schedule: withLineCount(scheduleOf(book), Math.min(Math.max(1, count), MAX_SCHEDULE_LINES)),
  });
}

/** The first date anchors the plan; the later ones belong to their own installment. */
export function withDueDate(
  book: ContractBook,
  { index, due }: { index: number; due: string },
): ContractBook {
  if (index === 0) return withTerms(book, { firstDueDate: due });
  const schedule = scheduleOf(book);
  const line = { ...(schedule[index] ?? plannedScheduleLine), dueDate: due };
  return withTerms(book, { schedule: withLine(schedule, { index, line }) });
}

export function withMethod(
  book: ContractBook,
  { index, method }: { index: number; method: string | undefined },
): ContractBook {
  const schedule = scheduleOf(book);
  const line = withPlannedMethod(schedule[index] ?? plannedScheduleLine, method);
  return withTerms(book, { schedule: withLine(schedule, { index, line }) });
}

export function withInstallmentAmount(
  book: ContractBook,
  { index, amountCents, netCents }: { index: number; amountCents: number; netCents: number },
): ContractBook {
  return withTerms(book, {
    schedule: withAmount(scheduleOf(book), { index, amountCents, netCents }),
  });
}

export function withEvenSplit(book: ContractBook): ContractBook {
  return withTerms(book, { schedule: withoutAmounts(scheduleOf(book)) });
}

export type BookView = {
  /** What is charged for the book before the scholarship. */
  priceCents: number;
  referenceCents: number;
  netCents: number;
  lines: ScheduleLineView[];
  custom: boolean;
  /** What does not add up whatever the person does next. */
  issue: string;
  /** What is only wrong once the person tries to move on. */
  pending: string;
  /** Worth a look, but accepted: a due date outside the contract term. */
  notice: string;
};

export function bookView(
  book: ContractBook,
  {
    prices,
    period,
    methods,
  }: {
    prices: BookPrices;
    period: BookPeriod;
    methods?: readonly PaymentMethodOption[] | undefined;
  },
): BookView {
  const terms = book.acquisition;
  const schedule = scheduleOf(book);
  const referenceCents = bookQuote({ ...terms, priceOverrideCents: undefined }, prices).reference;
  const quote = safeQuote(terms, prices);
  const lines = scheduleView({
    schedule,
    netCents: quote.net,
    anchor: terms.firstDueDate ?? period.firstDueDate,
    methods,
    rates: {},
  });
  return {
    priceCents: terms.priceOverrideCents ?? referenceCents,
    referenceCents,
    netCents: quote.net,
    lines,
    custom: hasCustomAmounts(schedule),
    issue: quote.error || scheduleIssue(schedule, quote.net),
    pending: pendingIssue(terms, { lines, net: quote.net }),
    notice: quote.net > 0 && outsideTerm(lines, period) ? copyPt.bookDueOutsideTheTerm : "",
  };
}

function safeQuote(
  terms: ContractMaterialInput,
  prices: BookPrices,
): { net: number; error: string } {
  try {
    return { net: bookQuote(terms, prices).net, error: "" };
  } catch (error) {
    return { net: 0, error: error instanceof Error ? error.message : copyPt.checkTheBookPrice };
  }
}

function pendingIssue(
  terms: ContractMaterialInput,
  { lines, net }: { lines: ScheduleLineView[]; net: number },
): string {
  if (reasonMissing(terms)) return copyPt.enterTheReasonForTheBookScholarship;
  if (net <= 0) return "";
  if (lines.some((line) => !line.due)) return copyPt.enterTheDueDateOfEachInstallment;
  return datesInOrder(lines) ? "" : copyPt.theBookDueDatesMustBeInOrderAnd;
}

/** A cheaper book needs a written reason. */
export function reasonMissing(terms: ContractMaterialInput): boolean {
  return (terms.scholarshipPct ?? 0) > 0 && !terms.scholarshipAgreement?.trim();
}

function outsideTerm(lines: ScheduleLineView[], { startsOn, endsOn }: BookPeriod): boolean {
  if (!startsOn || !endsOn) return false;
  return lines.some(({ due }) => Boolean(due) && (due < startsOn || due > endsOn));
}

function datesInOrder(lines: ScheduleLineView[]): boolean {
  return materialDueDatesInPeriod(
    lines.map((line) => ({ externalInstallments: 1, dueDate: line.due })),
    { firstDueDate: lines[0]?.due ?? "" },
  );
}

/** "15/01 a 15/03/2027", without repeating the year when it is the same. */
export function duePeriod(lines: readonly ScheduleLineView[]): string {
  const firstDue = lines[0]?.due;
  const lastDue = lines.at(-1)?.due;
  if (!firstDue || !lastDue) return copyPt.dueDateToBeSet;
  const first = formatDateOnlyBR(firstDue);
  const last = formatDateOnlyBR(lastDue);
  if (lines.length === 1) return formatMessage(copyPt.formatDue, first);
  const sameYear = first.slice(-YEAR_LENGTH) === last.slice(-YEAR_LENGTH);
  return formatMessage(
    copyPt.inicioAnswerMonths,
    sameYear ? first.slice(0, -(YEAR_LENGTH + 1)) : first,
    last,
  );
}

/** How the book is split, in a few words: the second line of its summary. */
export function splitLabel(
  view: BookView,
  methods: readonly PaymentMethodOption[] | undefined,
): string {
  const { lines, netCents, custom } = view;
  if (netCents <= 0) return copyPt.noCharge;
  if (lines.length === 1)
    return (
      methods?.find((method) => method.code === lines[0]?.line.method)?.name ??
      copyPt.methodAtPayment
    );
  return custom
    ? formatMessage(copyPt.formatOfDifferentAmounts, lines.length)
    : evenSplitLabel(lines);
}

/** An even split leaves the odd cents in the last installment. */
function evenSplitLabel(lines: readonly ScheduleLineView[]): string {
  return installmentsLabel(lines.length, {
    installmentCents: lines[0]?.netCents ?? 0,
    lastInstallmentCents: lines.at(-1)?.netCents ?? 0,
  });
}

export function parseBooks(serialized: string | undefined): ContractBook[] {
  return serialized ? (JSON.parse(serialized) as ContractBook[]) : [];
}

export function booksTotal(books: readonly ContractBook[], prices: BookPrices | null): number {
  if (!prices) return 0;
  return books.reduce((sum, book) => sum + safeQuote(book.acquisition, prices).net, 0);
}
