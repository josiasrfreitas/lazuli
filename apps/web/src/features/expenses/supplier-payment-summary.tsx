import type { ReactElement } from "react";
import { FormSection } from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";

export function SupplierPaymentSummary({
  totalCents,
  remainingCents,
}: {
  totalCents: number;
  remainingCents: number | null;
}): ReactElement {
  return (
    <FormSection title="Resumo do pagamento">
      <dl aria-live="polite" className="grid grid-cols-[1fr_auto] gap-x-3 text-caption">
        <dt>Total a pagar</dt>
        <dd className="text-right font-numeric font-semibold">{money(totalCents)}</dd>
        <dt>Saldo após pagamento</dt>
        <dd className="text-right font-numeric">
          {remainingCents === null ? "—" : money(remainingCents)}
        </dd>
      </dl>
    </FormSection>
  );
}
