import type { Charge } from "@lazuli/domain/student-ledger";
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
