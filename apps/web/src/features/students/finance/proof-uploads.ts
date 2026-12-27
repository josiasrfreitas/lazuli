"use client";
import { useSyncExternalStore } from "react";
import { trpc } from "~/lib/trpc";
import copyPt from "../../../i18n/pt";
import { uploadPaymentProof } from "../../installments/payment/payment-proof";

type Upload = { id: string; file: File; error: string | null };
/** By payment. The file outlives the panel that sent it, so a failure can be tried again. */
let uploads: ReadonlyMap<string, Upload> = new Map();
const listeners = new Set<() => void>();
function put(paymentId: string, upload: Upload | null): void {
  const next = new Map(uploads);
  if (upload) next.set(paymentId, upload);
  else next.delete(paymentId);
  uploads = next;
  for (const tell of listeners) tell();
}
function subscribe(tell: () => void): () => void {
  listeners.add(tell);
  return () => listeners.delete(tell);
}
export type SendProof = (paymentId: string, file: File) => void;

/** The money is already recorded: the proof goes after it, and never records it again. */
export function useSendProof(studentId: string): SendProof {
  const utils = trpc.useUtils();
  return (paymentId, file) => {
    const before = uploads.get(paymentId);
    if (before && !before.error) return;
    // The same file goes again as the same proof, even if the first answer was lost.
    const id = before?.file === file ? before.id : crypto.randomUUID();
    put(paymentId, { id, file, error: null });
    const run = async (): Promise<void> => {
      try {
        await uploadPaymentProof({ id, paymentEntryId: paymentId, file });
        await utils.finance.studentLedger.invalidate({ studentId });
        put(paymentId, null);
      } catch (error) {
        const text = error instanceof Error ? error.message : copyPt.couldNotSendProofTryAgain;
        put(paymentId, { id, file, error: text });
      }
    };
    void run();
  };
}
export function useProofUpload(paymentId: string | undefined): Upload | null {
  const now = useSyncExternalStore(
    subscribe,
    () => uploads,
    () => uploads,
  );
  return (paymentId && now.get(paymentId)) || null;
}
