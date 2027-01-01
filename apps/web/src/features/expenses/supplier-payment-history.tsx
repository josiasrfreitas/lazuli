"use client";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement } from "react";
import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
} from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { SupplierProofDialog, supplierProofPath } from "./supplier-payment-proof";
import {
  SupplierPaymentReversalDialog,
  AllocationList,
  type HistoricalPayment,
} from "./supplier-payment-reversal";
import type { Payable } from "./use-supplier-payment-registration";

export function SupplierPaymentHistory({ row }: { row: Payable }): ReactElement {
  const [open, setOpen] = useState(false);
  const history = trpc.finance.supplierPaymentHistory.useQuery(
    { installmentId: row.id },
    { enabled: open },
  );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" variant="link" />}>{copyPt.history}</DialogTrigger>
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{copyPt.historyOfPayments}</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <div className="grid gap-3 break-words">
              <p>
                {row.supplier} · {row.reason} · {formatDateOnlyBR(row.dueDate)}
              </p>
              {history.isLoading && <p role="status">{copyPt.loadingPayments}</p>}
              {history.isError && (
                <Button variant="secondary" onClick={() => void history.refetch()}>
                  {copyPt.failedToLoadTryAgain}
                </Button>
              )}
              {history.data?.length === 0 && <p>{copyPt.noPaymentsOnTheRecord}</p>}
              {history.data?.map((payment) => (
                <PaymentHistoryEntry key={payment.id} row={row} payment={payment} />
              ))}
            </div>
          </DialogBody>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function PaymentHistoryEntry({
  row,
  payment,
}: {
  row: Payable;
  payment: HistoricalPayment;
}): ReactElement {
  const [action, setAction] = useState<"proof" | "reversal" | null>(null);
  const description = `${formatDateOnlyBR(payment.paidOn)} · ${payment.method} · ${money(payment.totalCents)}`;
  const { proof, reversal } = payment;
  return (
    <section className="border-t border-border pt-2 text-caption">
      <h3 className="font-semibold">{description}</h3>
      <p>
        {copyPt.registeredBy2} {payment.author}
      </p>
      <AllocationList allocations={payment.allocations} installmentId={row.id} />
      {reversal && (
        <p className="my-2">
          {copyPt.disfectedIn} {formatDateOnlyBR(reversal.occurredOn)} {copyPt.by} {reversal.author}
          <br />
          {copyPt.reasonLabel} {reversal.reason}
        </p>
      )}
      {proof ? (
        <SupplierProofLink id={payment.id} fileName={proof.fileName} />
      ) : (
        <Button size="sm" variant="link" onClick={() => setAction("proof")}>
          {copyPt.attachProof}
        </Button>
      )}
      {!reversal && (
        <Button size="sm" variant="ghost" onClick={() => setAction("reversal")}>
          {copyPt.undoPayment}
        </Button>
      )}
      {action === "reversal" && (
        <SupplierPaymentReversalDialog
          payment={payment}
          installmentId={row.id}
          close={() => setAction(null)}
        />
      )}
      {action === "proof" && (
        <SupplierProofDialog
          target={{ id: payment.id, supplier: row.supplier, description }}
          close={() => setAction(null)}
        />
      )}
    </section>
  );
}

function SupplierProofLink({ id, fileName }: { id: string; fileName: string }): ReactElement {
  return (
    <a
      className="text-interactive underline"
      href={supplierProofPath(id)}
      target="_blank"
      rel="noopener noreferrer"
    >
      {copyPt.openProof} {fileName}
    </a>
  );
}
