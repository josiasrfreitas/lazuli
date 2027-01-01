import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { materialInstallmentPlan } from "@lazuli/domain";
import { formatBRLFromCents as money } from "~/lib/format";

export function materialPaymentLabel(totalCents: number, count: number): string {
  return installmentsLabel(count, materialInstallmentPlan(totalCents, count));
}

/** Writes amounts already divided, so it accepts a plan that is still being typed. */
export function installmentsLabel(
  count: number,
  amounts: { installmentCents: number; lastInstallmentCents: number },
): string {
  const { installmentCents, lastInstallmentCents } = amounts;
  return installmentCents === lastInstallmentCents
    ? `${count} × ${money(installmentCents)}`
    : formatMessage(
        copyPt.format1,
        count - 1,
        money(installmentCents),
        money(lastInstallmentCents),
      );
}
