import { formatBRLFromCents as money } from "~/lib/format";
import type { Expected, ReceiptAnswer, ReceiptReading } from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { plural } from "./texts";

/** The amount, explained in one sentence. */
export function readingWords(reading: ReceiptReading, expected: Expected): string {
  const { base, days, punctual, lateFee, interest, total } = expected;
  const daysText = plural(days, [copyPt.ledgerDayOne, copyPt.ledgerDayMany]);
  switch (reading.case) {
    case "exact":
      return copyPt.ledgerReadExact;
    case "early":
      return formatMessage(copyPt.ledgerReadEarly, money(reading.punctual));
    case "full":
      return formatMessage(copyPt.ledgerReadFull, money(punctual));
    case "late-agreed":
      return days > 0
        ? formatMessage(copyPt.ledgerReadAgreed, daysText)
        : formatMessage(copyPt.ledgerReadKept, money(lateFee + interest));
    case "late-above":
      return formatMessage(copyPt.ledgerReadAbove, money(reading.extra), money(base));
    case "late-bare":
      return formatMessage(copyPt.ledgerReadBare, money(lateFee + interest));
    case "late-discount":
      return formatMessage(copyPt.ledgerReadLateDiscount, daysText);
    case "above":
      return formatMessage(copyPt.ledgerReadAboveOnTime, money(reading.extra), money(base));
    case "short":
      return total > base
        ? formatMessage(
            copyPt.ledgerReadShortLate,
            money(reading.missing),
            money(total),
            money(lateFee + interest),
          )
        : formatMessage(copyPt.ledgerReadShort, money(reading.missing), money(total));
  }
}

export function readingQuestion(reading: ReceiptReading): string | null {
  switch (reading.case) {
    case "above":
    case "late-above":
      return copyPt.ledgerAskAbove;
    case "late-bare":
      return copyPt.ledgerAskFees;
    case "late-discount":
      return formatMessage(copyPt.ledgerAskDiscount, money(reading.punctual));
    case "short":
      return copyPt.ledgerAskShort;
    default:
      return null;
  }
}

/** "elsewhere" is only of the screen: the surplus pays other charges that are open. */
export type PanelAnswer = ReceiptAnswer | "elsewhere";
const ANSWERS: Record<PanelAnswer, string> = {
  elsewhere: copyPt.ledgerOtherCharge,
  open: copyPt.ledgerLeaveOpen,
  forgive: copyPt.ledgerForgive,
  later: copyPt.ledgerChargeApart,
  fee: copyPt.ledgerFeesAnswer,
  next: copyPt.ledgerTakeFromNext,
  keep: copyPt.ledgerJustRecord,
};
export function answerOptions(
  reading: ReceiptReading,
  answers: readonly PanelAnswer[],
): { id: PanelAnswer; label: string }[] {
  return answers.map((id) => ({
    id,
    label:
      reading.case === "late-discount" && id === "forgive"
        ? copyPt.ledgerKeepDiscount
        : ANSWERS[id],
  }));
}
