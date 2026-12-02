"use client";

import type { ReactElement } from "react";
import { FileAttachmentDialog } from "@lazuli/ui";
import { MAX_PAYMENT_PROOF_BYTES, PAYMENT_PROOF_ACCEPT } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { sendProofFile } from "../installments/payment/payment-proof";

export type SupplierProofTarget = { id: string; supplier: string; description: string };

export function supplierProofPath(paymentId: string): string {
  return `/api/supplier-payment-proofs/${paymentId}`;
}

export function SupplierProofDialog({
  target,
  close,
}: {
  target: SupplierProofTarget;
  close: () => void;
}): ReactElement {
  const utils = trpc.useUtils();
  return (
    <FileAttachmentDialog
      open
      compact
      onOpenChange={(open) => {
        if (!open) close();
      }}
      onComplete={close}
      title="Anexar comprovante"
      description="Pagamento registrado. O comprovante ficará disponível no histórico das parcelas."
      target={{ name: target.supplier, description: target.description }}
      accept={PAYMENT_PROOF_ACCEPT}
      acceptLabel="PDF, JPG ou PNG"
      maxSize={MAX_PAYMENT_PROOF_BYTES}
      successTitle="Comprovante anexado"
      successDescription="O arquivo já está disponível no histórico do pagamento."
      onAttach={async ([file]) => {
        if (!file) throw new Error("Escolha o comprovante.");
        await sendProofFile(supplierProofPath(target.id), { file });
        void utils.finance.supplierPaymentHistory.invalidate();
      }}
    />
  );
}
