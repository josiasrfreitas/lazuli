import { addCalendarMonths } from "./civil-date.js";
import { splitPrincipal } from "./installment-amounts.js";

export const FINANCE_DUE_DAY_FIFTH = 5;
export const FINANCE_DUE_DAY_TENTH = 10;
export const FINANCE_DUE_DAY_FIFTEENTH = 15;
export const FINANCE_DUE_DAY_TWENTIETH = 20;
export const FINANCE_DUE_DAY_TWENTY_FIFTH = 25;

export const FINANCE_DUE_DAYS = [
  FINANCE_DUE_DAY_FIFTH,
  FINANCE_DUE_DAY_TENTH,
  FINANCE_DUE_DAY_FIFTEENTH,
  FINANCE_DUE_DAY_TWENTIETH,
  FINANCE_DUE_DAY_TWENTY_FIFTH,
] as const;

export type DueDay = (typeof FINANCE_DUE_DAYS)[number];

export type GeneratedInstallment = {
  sequenceNumber: number;
  amountCents: number;
  dueDate: string;
};

export type InstallmentGenerationErrorCode =
  | "INVALID_PRINCIPAL"
  | "INVALID_INSTALLMENT_COUNT"
  | "INVALID_DUE_DAY";

export class InstallmentGenerationError extends Error {
  readonly code: InstallmentGenerationErrorCode;

  constructor(code: InstallmentGenerationErrorCode, message: string) {
    super(message);
    this.name = "InstallmentGenerationError";
    this.code = code;
  }
}

const USUAL_INSTALLMENT_COUNT = 120;

export type ManyInstallments = { count: string; lastDueDate: string; notice: string };

/**
 * More than ten years of monthly installments is unusual, and never refused. The form says it
 * before saving, with the number and the last due date on the button itself.
 */
export function manyInstallments(input: {
  installmentCount: number;
  firstDueDate: string;
}): ManyInstallments | null {
  const { installmentCount, firstDueDate } = input;
  if (installmentCount <= USUAL_INSTALLMENT_COUNT) return null;
  const count = installmentCount.toLocaleString("pt-BR");
  const lastDueDate = addCalendarMonths(firstDueDate, installmentCount - 1);
  const last = lastDueDate.split("-").toReversed().join("/");
  return {
    count,
    lastDueDate,
    notice: `São ${count} parcelas, a última em ${last}. Confira se a quantidade está certa.`,
  };
}

/** Next calendar occurrence of `dueDay` strictly after `startDate` (D-0011). */
export function deriveFirstDueDate(input: { startDate: string; dueDay: number }): string {
  assertDueDay(input.dueDay);

  const { startDate, dueDay } = input;
  const candidate = addCalendarMonths(startDate, { months: 0, day: dueDay });
  return candidate > startDate
    ? candidate
    : addCalendarMonths(startDate, { months: 1, day: dueDay });
}

export function generateInstallments(input: {
  principalAmountCents: number;
  installmentCount: number;
  startDate: string;
  dueDay: number;
}): GeneratedInstallment[] {
  assertGenerationInput(input);

  const amounts = splitPrincipal(input.principalAmountCents, input.installmentCount);
  const firstDueDate = deriveFirstDueDate({ startDate: input.startDate, dueDay: input.dueDay });

  return amounts.map((amountCents, index) => ({
    sequenceNumber: index + 1,
    amountCents,
    dueDate: addCalendarMonths(firstDueDate, { months: index, day: input.dueDay }),
  }));
}

function assertGenerationInput(input: {
  principalAmountCents: number;
  installmentCount: number;
  dueDay: number;
}): void {
  if (input.principalAmountCents <= 0) {
    throw new InstallmentGenerationError(
      "INVALID_PRINCIPAL",
      "Principal amount must be greater than zero.",
    );
  }

  if (input.installmentCount < 1) {
    throw new InstallmentGenerationError(
      "INVALID_INSTALLMENT_COUNT",
      "Installment count must be at least one.",
    );
  }

  assertDueDay(input.dueDay);
}

function assertDueDay(dueDay: number): asserts dueDay is DueDay {
  if (!FINANCE_DUE_DAYS.includes(dueDay as DueDay)) {
    throw new InstallmentGenerationError(
      "INVALID_DUE_DAY",
      "Due day must be one of 5, 10, 15, 20, or 25.",
    );
  }
}
