"use client";
import copyPt from "../../../i18n/pt";
import type { PaymentProofUpload } from "@lazuli/validators";

import type { ReceiptFields } from "./receipt-fields";

export type PaymentProofDraft = {
  id: string;
  file: File | undefined;
  error: string;
  fields?: ReceiptFields;
};
export type PaymentProofDrafts = Record<string, PaymentProofDraft | undefined>;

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
