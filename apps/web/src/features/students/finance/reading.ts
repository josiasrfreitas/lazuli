import { formatBRLFromCents as money } from "~/lib/format";
import {
  creditOf,
  hasReceipt,
  lowerDiscount,
  type Charge,
  type Expected,
  type ReceiptAnswer,
  type ReceiptReading,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { feesWords, plural } from "./texts";

/** The charge asks for something else than its price, so the sum has to be on screen. */
export const hasMore = (charge: Charge): boolean => hasReceipt(charge) || creditOf(charge) > 0;

/** What the amount matches: the price, or the sum that made it another. */
export function exactWords(charge: Charge, expected: Expected): string {
  const { total, lateFee, interest } = expected;
  if (total === charge.cents && !hasMore(charge)) return copyPt.ledgerReadExact;
  if (hasReceipt(charge)) return copyPt.ledgerReadRest;
  const credit = creditOf(charge);
  const fees = lateFee + interest;
  // Whatever else lowers the price is a discount, of this charge or of the enrollment.
  const discount = Math.max(0, charge.cents - credit + fees - total);
  const less = [
    ...(discount > 0 ? [formatMessage(copyPt.ledgerSumDiscount, money(discount))] : []),
    ...(credit > 0 ? [formatMessage(copyPt.ledgerSumCredit, money(credit))] : []),
  ];
  const taken = [money(charge.cents), ...less].join(" − ");
  const sum = fees > 0 ? `${taken} + ${feesOf(expected)}` : taken;
  return formatMessage(copyPt.ledgerReadSum, sum, money(total));
}
const feesOf = (expected: Expected): string =>
  formatMessage(copyPt.formatOf3, money(expected.lateFee + expected.interest), feesWords(expected));

const LATE_DISCOUNT = "late-discount";
function shortWords(missing: number, { base, lateFee, interest, total }: Expected): string {
  return total > base
    ? formatMessage(
        copyPt.ledgerReadShortLate,
        money(missing),
        money(total),
        money(lateFee + interest),
      )
    : formatMessage(copyPt.ledgerReadShort, money(missing), money(total));
}
const ABOVE: Partial<Record<ReceiptReading["case"], string>> = {
  above: copyPt.ledgerReadAboveOnTime,
  "late-above": copyPt.ledgerReadAbove,
  between: copyPt.ledgerReadBetween,
};
/** The amount, explained in one sentence. */
export function readingWords(reading: ReceiptReading, expected: Expected): string {
  const { daysLate, punctual, lateFee, interest, total } = expected;
  const above = ABOVE[reading.case];
  if (above) {
    const limit = reading.case === "between" ? total : expected.base;
    return formatMessage(above, money(reading.extra), money(limit));
  }
  const daysText = plural(daysLate, [copyPt.formatPayDay, copyPt.formatDays]);
  switch (reading.case) {
    case "exact": {
      return copyPt.ledgerReadRest;
    }
    case "early": {
      return formatMessage(copyPt.ledgerReadEarly, money(reading.punctual));
    }
    case "full": {
      return formatMessage(copyPt.ledgerReadFull, money(punctual));
    }
    case "late-agreed": {
      return sumWords(reading, { expected, cents: total });
    }
    case "late-bare": {
      return formatMessage(copyPt.ledgerReadBare, money(lateFee + interest));
    }
    case LATE_DISCOUNT: {
      return formatMessage(copyPt.ledgerReadLateDiscount, daysText);
    }
    default: {
      return shortWords(reading.missing, expected);
    }
  }
}

export const interestLabel = (days: number): string =>
  days > 0
    ? plural(days, [copyPt.ledgerInterestDaysOne, copyPt.ledgerInterestDaysMany])
    : copyPt.interestCharges;
/** "R$ 250,00 + juros de 47 dias = R$ 257,83": the parts, by name, and what they add up to. */
export function sumWords(
  reading: ReceiptReading,
  { expected, cents }: { expected: Expected; cents: number },
): string {
  // Before the new date comes, all there is to pay on top is the interest of before it.
  if (reading.case === "late-agreed" && !expected.late)
    return formatMessage(copyPt.ledgerReadKept, money(expected.lateFee + expected.interest));
  const parts = [
    money(expected.base),
    ...(reading.lateFee > 0 ? [copyPt.payLateFee.toLowerCase()] : []),
    ...(reading.interest > 0 ? [interestLabel(expected.days).toLowerCase()] : []),
  ];
  return `${parts.join(" + ")} = ${money(cents)}`;
}
/** What becomes of the part that did not come in, for an amount that needs no question. */
export function settledWords(reading: ReceiptReading, answer: PanelAnswer): string | null {
  if (reading.case === "late-bare")
    return answer === "later" ? copyPt.ledgerFeesApart : copyPt.ledgerFeesForgiven;
  if (reading.case !== LATE_DISCOUNT) return null;
  return answer === "open"
    ? formatMessage(copyPt.ledgerDiscountOpen, money(reading.punctual))
    : copyPt.ledgerDiscountKept;
}

export function readingQuestion(reading: ReceiptReading): string | null {
  switch (reading.case) {
    case "above":
    case "between":
    case "late-above": {
      return copyPt.ledgerAskAbove;
    }
    case "late-bare": {
      return copyPt.ledgerAskFees;
    }
    case LATE_DISCOUNT: {
      return formatMessage(copyPt.ledgerAskDiscount, money(reading.punctual));
    }
    case "short": {
      return copyPt.ledgerAskShort;
    }
    default: {
      return null;
    }
  }
}

/** "elsewhere" is only of the screen: the surplus pays other charges that are open. */
export type PanelAnswer = ReceiptAnswer | "elsewhere";
const ANSWERS: Record<PanelAnswer, string> = {
  elsewhere: copyPt.otherBilling,
  lower: copyPt.ledgerLowerDiscount,
  open: copyPt.ledgerLeaveOpen,
  forgive: copyPt.treatmentForgive,
  later: copyPt.ledgerChargeApart,
  fee: copyPt.ledgerFeesAnswer,
  next: copyPt.ledgerTakeFromNext,
  keep: copyPt.ledgerJustRecord,
};
export function answerOptions(
  reading: ReceiptReading,
  { answers, nextReached }: { answers: readonly PanelAnswer[]; nextReached: number },
): { id: PanelAnswer; label: string }[] {
  const labels = { ...ANSWERS };
  if (reading.case === LATE_DISCOUNT) labels.forgive = copyPt.ledgerKeepDiscount;
  if (reading.case === "short") labels.forgive = copyPt.ledgerOneOffDiscount;
  if (nextReached > 1) labels.next = copyPt.ledgerTakeFromNexts;
  if (reading.case === "between") {
    labels.lower = formatMessage(copyPt.ledgerLowerDiscount, money(lowerDiscount(reading)));
    labels.next = formatMessage(copyPt.ledgerKeepAsCredit, money(reading.extra));
  }
  return answers.map((id) => ({ id, label: labels[id] }));
}

const TENFOLD = 10;
const HUNDREDFOLD = 100;
const SLIPS = [TENFOLD, HUNDREDFOLD];
/** The digits of the amount expected, with the comma in another place. */
export function slippedComma(cents: number | null, expected: number): boolean {
  return Boolean(cents) && SLIPS.some((times) => cents! * times === expected);
}
/**
 * Says what is odd about the amount; it can be registered all the same. `own` is the part that
 * stays in the charge with the answer chosen, so what is beyond it is the surplus told above.
 */
export function unusualWords(
  cents: number,
  { total, own }: { total: number; own: number },
): string {
  if (cents < total) return formatMessage(copyPt.ledgerSmallAmount, money(cents), money(total));
  const times = SLIPS.find((slip) => total * slip === cents);
  return times
    ? formatMessage(copyPt.ledgerTimesAmount, money(cents), times, money(total))
    : formatMessage(copyPt.ledgerUnusualAmount, money(cents - own), money(own));
}
