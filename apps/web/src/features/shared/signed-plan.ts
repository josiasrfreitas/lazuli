import type { SignedPlan } from "@lazuli/validators";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";

/** What was signed, for a contract whose plan is another by now. */
export function signedPlanWords({ count, totalCents, endsOn }: SignedPlan): string {
  return endsOn
    ? formatMessage(copyPt.ledgerSignedWas, count, money(totalCents), date(endsOn))
    : formatMessage(copyPt.ledgerSignedWasOpen, count, money(totalCents));
}
