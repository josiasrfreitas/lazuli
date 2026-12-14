import copyPt from "../../i18n/pt";
import { addCalendarMonths, materialFinalPriceQuote } from "@lazuli/domain";
import type { ContractMaterialInput } from "@lazuli/validators";
import { bookQuote } from "./book-agreement";

export type ScheduleLine = NonNullable<ContractMaterialInput["schedule"]>[number];
export type PaymentMethodOption = {
  code: string;
  name: string;
  allowsExternalInstallments: boolean;
};

export const initialScheduleLine: ScheduleLine = { method: "PIX", externalInstallments: 1 };
/** Enrollment only plans the receivable: the method is chosen when the payment is registered. */
export const plannedScheduleLine: ScheduleLine = { externalInstallments: 1 };

/**
 * Plan-only lines stay at the nominal value: a method is only an intention, so it carries no card
 * installments and no fee. Clearing it leaves the choice to the payment.
 */
export function withPlannedMethod(line: ScheduleLine, method: string | undefined): ScheduleLine {
  return {
    ...(method ? { method, cardFeePct: 0 } : {}),
    externalInstallments: 1,
    ...(line.dueDate ? { dueDate: line.dueDate } : {}),
    ...(line.amountCents === undefined ? {} : { amountCents: line.amountCents }),
  };
}
export const MAX_SCHEDULE_LINES = 24;

export type ScheduleLineView = {
  line: ScheduleLine;
  due: string;
  /** What the school receives from this receivable. */
  netCents: number;
  card: boolean;
  defaultRate: number | undefined;
  rate: number | undefined;
  /** What the student pays, fee included; null while the rate is missing or invalid. */
  totalCents: number | null;
};

/** Even split in centavos; the remainder goes to the last receivable. */
export function evenAmounts(netCents: number, count: number): number[] {
  const unit = Math.floor(netCents / count);
  return Array.from({ length: count }, (_slot, index) =>
    index === count - 1 ? netCents - unit * index : unit,
  );
}

export function hasCustomAmounts(schedule: readonly ScheduleLine[]): boolean {
  return schedule.length > 0 && schedule.every((line) => line.amountCents !== undefined);
}

export function scheduleAmounts(schedule: readonly ScheduleLine[], netCents: number): number[] {
  return hasCustomAmounts(schedule)
    ? schedule.map((line) => line.amountCents ?? 0)
    : evenAmounts(netCents, schedule.length);
}

export function withoutAmounts(schedule: readonly ScheduleLine[]): ScheduleLine[] {
  return schedule.map(({ amountCents: _amount, ...line }) => line);
}

/** Resizes the plan; a manual split no longer adds up, so it returns to the even split. */
export function withLineCount(schedule: readonly ScheduleLine[], count: number): ScheduleLine[] {
  return withoutAmounts(
    Array.from(
      { length: count },
      (_slot, index) => schedule[index] ?? { ...(schedule.at(-1) ?? initialScheduleLine) },
    ),
  ).map(({ dueDate, ...line }, index) =>
    index < schedule.length && dueDate ? { ...line, dueDate } : line,
  );
}

export function withLine(
  schedule: readonly ScheduleLine[],
  { index, line }: { index: number; line: ScheduleLine },
): ScheduleLine[] {
  return schedule.map((item, position) => (position === index ? line : item));
}

export function withoutLine(schedule: readonly ScheduleLine[], index: number): ScheduleLine[] {
  return withLineCount(
    schedule.filter((_line, position) => position !== index),
    schedule.length - 1,
  );
}

/** A new method starts at one card installment and the default fee. */
export function withMethod(line: ScheduleLine, method: string): ScheduleLine {
  return {
    method,
    externalInstallments: 1,
    ...(line.dueDate ? { dueDate: line.dueDate } : {}),
    ...(line.amountCents === undefined ? {} : { amountCents: line.amountCents }),
  };
}

/** A new card installment count uses its default fee again. */
export function withCardInstallments(line: ScheduleLine, count: number): ScheduleLine {
  const { cardFeePct: _fee, ...rest } = line;
  return { ...rest, externalInstallments: count };
}

export function withRate(line: ScheduleLine, cardFeePct: number | undefined): ScheduleLine {
  const { cardFeePct: _fee, ...rest } = line;
  return cardFeePct === undefined ? rest : { ...rest, cardFeePct };
}

/** Edits one amount; the last receivable absorbs the difference so the total stays fixed. */
export function withAmount(
  schedule: readonly ScheduleLine[],
  { index, amountCents, netCents }: { index: number; amountCents: number; netCents: number },
): ScheduleLine[] {
  const amounts = scheduleAmounts(schedule, netCents);
  amounts[index] = amountCents;
  const last = amounts.length - 1;
  amounts[last] = netCents - amounts.slice(0, last).reduce((sum, amount) => sum + amount, 0);
  return schedule.map((line, position) => ({ ...line, amountCents: amounts[position] }));
}

export function scheduleIssue(schedule: readonly ScheduleLine[], netCents: number): string {
  if (!hasCustomAmounts(schedule) || netCents <= 0) return "";
  const amounts = scheduleAmounts(schedule, netCents);
  if (amounts.some((amount) => amount <= 0))
    return copyPt.theAmountsExceedTheBooksTotalPriceAdjustThe;
  if (amounts.reduce((sum, amount) => sum + amount, 0) !== netCents)
    return "A soma das parcelas precisa ser igual ao valor do livro.";
  return "";
}

export function scheduleView({
  schedule,
  netCents,
  anchor,
  methods,
  rates,
}: {
  schedule: readonly ScheduleLine[];
  netCents: number;
  anchor: string;
  methods: readonly PaymentMethodOption[] | undefined;
  rates: Record<string, number>;
}): ScheduleLineView[] {
  const amounts = scheduleAmounts(schedule, netCents);
  return schedule.map((line, index) => {
    const card = Boolean(
      methods?.find((method) => method.code === line.method)?.allowsExternalInstallments,
    );
    const defaultRate = card ? rates[String(line.externalInstallments)] : 0;
    const rate = line.cardFeePct ?? defaultRate;
    const net = amounts[index] ?? 0;
    const totalCents = studentTotal(net, rate);
    return {
      line,
      due:
        index === 0 ? anchor : (line.dueDate ?? (anchor ? addCalendarMonths(anchor, index) : "")),
      netCents: net,
      card,
      defaultRate,
      rate,
      totalCents,
    };
  });
}

function studentTotal(netCents: number, rate: number | undefined): number | null {
  if (rate === undefined || netCents <= 0) return null;
  try {
    return materialFinalPriceQuote({ cashCents: netCents, cardFeePct: rate }).totalCents;
  } catch {
    return null;
  }
}

/** Short method mix for summaries: "Pix + Crédito 2×". */
export function methodMix(
  schedule: readonly ScheduleLine[],
  methods: readonly PaymentMethodOption[] | undefined,
): string {
  const labels = schedule.map((line) => {
    const method = methods?.find((item) => item.code === line.method);
    const name = method?.name ?? line.method ?? copyPt.chooseAtPayment;
    return method?.allowsExternalInstallments && line.externalInstallments > 1
      ? `${name} ${line.externalInstallments}×`
      : name;
  });
  return [...new Set(labels)].join(" + ");
}

type PricedBook = { acquisition?: ContractMaterialInput | undefined };

/** First manual split that does not add up, across the books of a draft. */
export function booksScheduleIssue(
  serializedBooks: string | undefined,
  prices: Parameters<typeof bookQuote>[1] | null | undefined,
): string {
  if (!serializedBooks || !prices) return "";
  for (const book of JSON.parse(serializedBooks) as PricedBook[]) {
    if (!book.acquisition?.schedule) continue;
    try {
      const issue = scheduleIssue(
        book.acquisition.schedule,
        bookQuote(book.acquisition, prices).net,
      );
      if (issue) return issue;
    } catch {
      return copyPt.checkTheAgreedPriceForTheBooks;
    }
  }
  return "";
}
