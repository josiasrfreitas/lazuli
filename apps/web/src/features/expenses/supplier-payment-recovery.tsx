"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement, RefObject } from "react";
import { Button, DialogBody, DialogFooter, FormSection } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { SupplierPaymentHistory } from "./supplier-payment-history";
import { paymentTotal, type SupplierPaymentAttempt } from "./use-supplier-payment-registration";

/** The last send had no answer: the same payment again, its history, or a different one. */
export function SupplierPaymentRecovery({
  attempt,
  methods,
  retry,
  pending,
  failure,
  onRepeat,
  onAnother,
}: {
  attempt: SupplierPaymentAttempt;
  methods: { code: string; name: string }[];
  retry: RefObject<HTMLButtonElement | null>;
  pending: boolean;
  failure: string;
  onRepeat: () => void;
  onAnother: () => void;
}): ReactElement {
  const { input, rows } = attempt;
  const method = methods.find(({ code }) => code === input.method)?.name ?? input.method;
  return (
    <div className="mt-3 flex min-h-0 flex-col">
      <DialogBody>
        <div className="grid gap-3">
          {failure && (
            <p role="alert" className="text-caption text-destructive">
              {failure}
            </p>
          )}
          <p className="text-caption">{copyPt.supplierPaymentUnanswered}</p>
          <FormSection title={rows[0]?.supplier ?? copyPt.supplier}>
            {rows.map((row) => (
              <div
                key={row.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 border-b border-border pb-2 text-caption"
              >
                <div className="min-w-0 break-words">
                  <p className="font-semibold">{row.reason}</p>
                  <p>
                    {copyPt.dueIn} {formatDateOnlyBR(row.dueDate)}
                  </p>
                </div>
                <div className="grid justify-items-end">
                  <span className="font-numeric">
                    {money(
                      input.allocations.find(({ installmentId }) => installmentId === row.id)
                        ?.amountCents ?? 0,
                    )}
                  </span>
                  <SupplierPaymentHistory row={row} />
                </div>
              </div>
            ))}
          </FormSection>
          <p className="text-caption">
            {formatDateOnlyBR(input.paidOn)} · {method} ·{" "}
            <span className="font-numeric font-semibold">{money(paymentTotal(input))}</span>
          </p>
        </div>
      </DialogBody>
      <DialogFooter className="flex-row flex-wrap justify-end">
        <Button size="sm" variant="secondary" type="button" disabled={pending} onClick={onAnother}>
          {copyPt.supplierPaymentAnother}
        </Button>
        <Button size="sm" type="button" ref={retry} disabled={pending} onClick={onRepeat}>
          {pending ? copyPt.registeringEllipsis : copyPt.supplierPaymentRepeat}
        </Button>
      </DialogFooter>
    </div>
  );
}
