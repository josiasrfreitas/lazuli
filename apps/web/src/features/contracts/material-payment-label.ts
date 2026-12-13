import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { materialInstallmentPlan } from "@lazuli/domain";
import { formatBRLFromCents as money } from "~/lib/format";

export function materialPaymentLabel(totalCents: number, count: number): string {
  const plan = materialInstallmentPlan(totalCents, count);
  return plan.installmentCents === plan.lastInstallmentCents
    ? `${count} × ${money(plan.installmentCents)}`
    : formatMessage(
        copyPt.format1,
        count - 1,
        money(plan.installmentCents),
        money(plan.lastInstallmentCents),
      );
}
