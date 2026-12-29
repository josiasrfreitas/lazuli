import {
  accountOf,
  expectedOn,
  lastHeld,
  owedToday,
  type Charge,
  type Expected,
  type Fate,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import copyPt from "../../../i18n/pt";
import { chargeLabel, nameOf, type Told } from "./texts";
import type { LedgerExtras } from "./use-ledger-saving";

const USUAL_METHOD = "PIX";
/** All of the last receipt goes back today, the way it came. */
export function refundOf(
  charge: Charge,
  { today, reason }: { today: string; reason?: string },
): NonNullable<LedgerExtras["refunds"]> {
  const last = lastHeld(charge);
  return last
    ? [
        {
          receiptId: last.id,
          on: today,
          method: last.method ?? USUAL_METHOD,
          cents: last.cents,
          ...(reason && { reason }),
        },
      ]
    : [];
}
export function refundText(charge: Charge, told: Told): string {
  return formatMessage(
    copyPt.ledgerDidGiveBack,
    money(lastHeld(charge)?.cents ?? 0),
    chargeLabel(charge, told).toLowerCase(),
  );
}

/** Other charges that this money had also paid, and what each of them owes again. */
export function reopenedWords(
  { id: from }: Charge,
  { before, after, today }: { before: LedgerFacts; after: LedgerFacts; today: string },
): string {
  const owedIn = (ledger: LedgerFacts, id: string): number =>
    owedOn(ledger, { id, on: today })?.total ?? 0;
  return after.charges
    .flatMap((row) => {
      const cents = row.id === from ? 0 : owedIn(after, row.id) - owedIn(before, row.id);
      return cents > 0
        ? [formatMessage(copyPt.ledgerOwesAgain, nameOf(row, after), date(row.due), money(cents))]
        : [];
    })
    .join(" ");
}

function openWords({ total, lateFee, interest }: Expected, pattern: string): string {
  const words = formatMessage(pattern, money(total));
  const fees = lateFee + interest;
  if (fees <= 0) return words;
  let including = copyPt.ledgerWithFeesIn;
  if (lateFee === 0) including = copyPt.ledgerWithInterestIn;
  else if (interest === 0) including = copyPt.ledgerWithFeeIn;
  return formatMessage(including, words, money(fees));
}
/** What the charge owes after the deed, read from the very facts that the button would save. */
export function owedAfter(
  charge: Charge,
  input: { before: LedgerFacts; after: LedgerFacts; deed: "refund" | "withdraw"; today: string },
): string | null {
  const { before, after, deed, today } = input;
  const owed = owedOn(after, { id: charge.id, on: today });
  if (!owed) return null;
  if (deed === "withdraw") return openWords(owed, copyPt.ledgerNeverCame);
  const partial = owedToday(accountOf(before, charge), today) > 0;
  return openWords(owed, partial ? copyPt.ledgerStaysOpen : copyPt.ledgerReopens);
}
/** What it asks for on a day; null when it asks for nothing. */
export function owedOn(
  ledger: LedgerFacts,
  { id, on }: { id: string; on: string },
): Expected | null {
  const row = ledger.charges.find((charge) => charge.id === id);
  const account = row && accountOf(ledger, row);
  return account && owedToday(account, on) > 0 ? expectedOn(account, on) : null;
}
export function owedOnWords(owed: Expected, on: string): string {
  return openWords(owed, formatMessage(copyPt.ledgerOwesOn, date(on), "{0}"));
}

/** The button says the result, and the history keeps the same thing with the reason. */
export function fateWords(
  charge: Charge,
  { fate, stands, told }: { fate: Fate; stands: boolean; told: Told },
): { action: string; did: string } {
  const cents = money(lastHeld(charge)?.cents ?? 0);
  const did = refundText(charge, told);
  if (fate.do === "open") return { action: formatMessage(copyPt.ledgerGiveBackOpen, cents), did };
  if (fate.do === "due") {
    const moved = formatMessage(copyPt.ledgerDidGiveBackDue, did, date(fate.due));
    return {
      action: formatMessage(copyPt.ledgerGiveBackDue, cents, date(fate.due)),
      did: fate.forgives ? formatMessage(copyPt.ledgerDidGiveBackZeroed, moved) : moved,
    };
  }
  if (stands)
    return {
      action: formatMessage(copyPt.ledgerGiveBackCancelRest, cents),
      did: formatMessage(copyPt.ledgerDidGiveBackRest, did),
    };
  const pattern =
    charge.kind === "TUITION" ? copyPt.ledgerGiveBackCancel : copyPt.ledgerGiveBackCancelCharge;
  return {
    action: formatMessage(pattern, cents),
    did: formatMessage(copyPt.ledgerDidGiveBackCancel, did),
  };
}
