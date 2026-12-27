import type { SignedPlanNow } from "@lazuli/validators";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";

/** What was signed, for a contract whose plan is another by now, or that nobody kept it. */
export function signedPlanWords(signed: NonNullable<SignedPlanNow>): string {
  if (signed === "unknown") return copyPt.ledgerSignedUnknown;
  const { count, totalCents, endsOn } = signed;
  return endsOn
    ? formatMessage(copyPt.ledgerSignedWas, count, money(totalCents), date(endsOn))
    : formatMessage(copyPt.ledgerSignedWasOpen, count, money(totalCents));
}
