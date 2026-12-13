"use client";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { FileUpload } from "@lazuli/ui";
import {
  MAX_PAYMENT_PROOF_BYTES,
  PAYMENT_PROOF_ACCEPT,
  type PaymentProofUpload,
} from "@lazuli/validators";

import type { ReceiptFields } from "./receipt-fields";

export type PaymentProofDraft = {
  id: string;
  file: File | undefined;
  error: string;
  fields?: ReceiptFields;
};
export type PaymentProofDrafts = Record<string, PaymentProofDraft | undefined>;

export function PaymentProofPicker({
  label = copyPt.proofOfPayment,
  description,
  value,
  disabled,
  onChange,
  onError,
}: {
  label?: string;
  description?: string | undefined;
  value: PaymentProofDraft | undefined;
  disabled: boolean;
  onChange: (file: File | undefined) => void;
  onError: (message: string) => void;
}): ReactElement {
  return (
    <div className="grid gap-2 border-t border-border px-3 py-3">
      <p className="text-caption font-medium">
        {label} <span className="font-normal text-muted-foreground">{copyPt.bulletOptional}</span>
      </p>
      {description && <p className="text-caption text-muted-foreground">{description}</p>}
      <FileUpload
        compact
        layout="inline"
        value={value?.file ? [value.file] : []}
        onValueChange={(files) => onChange(files[0])}
        onValidationError={onError}
        accept={PAYMENT_PROOF_ACCEPT}
        acceptLabel="PDF, JPG ou PNG"
        maxSize={MAX_PAYMENT_PROOF_BYTES}
        disabled={disabled}
      />
    </div>
  );
}

export async function uploadPaymentProof(input: {
  id: string;
  paymentEntryId: string;
  file: File;
}): Promise<void> {
  return sendProofFile("/api/payment-proofs", {
    file: input.file,
    owner: {
      id: input.id,
      paymentEntryId: input.paymentEntryId,
    },
  });
}

export async function sendProofFile(
  path: string,
  { file, owner }: { file: File; owner?: Pick<PaymentProofUpload, "id" | "paymentEntryId"> },
): Promise<void> {
  const metadata = {
    ...owner,
    fileName: file.name,
    contentType: file.type as PaymentProofUpload["contentType"],
    byteLength: file.size,
  };
  const response = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": file.type,
      "X-Upload-Metadata": encodeURIComponent(JSON.stringify(metadata)),
    },
    body: file,
  }).catch(() => {
    throw new Error(copyPt.connectionFailureTrySendingTheProofAgain);
  });
  if (!response.ok) {
    const result = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new Error(result?.message ?? copyPt.couldNotSendProofTryAgain);
  }
}
