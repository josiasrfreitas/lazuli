import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { FormSection } from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";

export function SupplierPaymentSummary({
  totalCents,
  remainingCents,
}: {
  totalCents: number | null;
  remainingCents: number | null;
}): ReactElement {
  return (
    <FormSection title={copyPt.summaryOfPayment}>
      <dl aria-live="polite" className="grid grid-cols-[1fr_auto] gap-x-3 text-caption">
        <dt>{copyPt.totalPayable}</dt>
        <dd className="text-right font-numeric font-semibold">
          {totalCents === null ? "—" : money(totalCents)}
        </dd>
        <dt>{copyPt.balanceAfterPayment}</dt>
        <dd className="text-right font-numeric">
          {remainingCents === null ? "—" : money(remainingCents)}
        </dd>
      </dl>
    </FormSection>
  );
}
