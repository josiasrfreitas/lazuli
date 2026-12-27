import {
  accountOf,
  expectedOn,
  owedToday,
  type Charge,
  type Expected,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import { formatBRLFromCents as money } from "~/lib/format";
import copyPt from "../../../i18n/pt";
import { chargeLabel } from "./texts";
import type { LedgerExtras } from "./use-ledger-saving";

const USUAL_METHOD = "PIX";
/** All of the last receipt goes back today, the way it came. */
export function refundOf(charge: Charge, today: string): NonNullable<LedgerExtras["refunds"]> {
  const last = charge.receipts.at(-1);
  return last
    ? [{ receiptId: last.id, on: today, method: last.method ?? USUAL_METHOD, cents: last.cents }]
    : [];
}
export function refundText(charge: Charge): string {
  return formatMessage(
    copyPt.ledgerDidGiveBack,
    money(charge.receipts.at(-1)?.cents ?? 0),
    chargeLabel(charge).toLowerCase(),
  );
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
  const row = after.charges.find(({ id }) => id === charge.id);
  const account = row && accountOf(after, row);
  if (!account || owedToday(account, today) <= 0) return null;
  const owed = expectedOn(account, today);
  if (deed === "withdraw") return openWords(owed, copyPt.ledgerNeverCame);
  const partial = owedToday(accountOf(before, charge), today) > 0;
  return openWords(owed, partial ? copyPt.ledgerStaysOpen : copyPt.ledgerReopens);
}
