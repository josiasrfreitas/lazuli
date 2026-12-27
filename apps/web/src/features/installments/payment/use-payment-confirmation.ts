"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useRef, useState, type RefObject } from "react";
import type { PaymentOperationInput } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { isSignedOut } from "~/features/shared/session-expired";
import { uploadPaymentProof, type PaymentProofDrafts } from "./payment-proof";
import type { RegisteredPayment } from "./registered-payment";

type PendingProof = { id: string; file: File; paymentEntryId: string };
type Attempt = {
  command: PaymentOperationInput;
  proofs: PaymentProofDrafts;
  summary: RegisteredPayment;
};
type PaymentConfirmation = {
  locked: boolean;
  submitting: boolean;
  uploading: boolean;
  registered: boolean;
  uncertain: boolean;
  /** Refused for lack of a session: nothing was recorded and the same command can be resent. */
  signedOut: boolean;
  error: string | null;
  isSubmitting: () => boolean;
  clearError: () => void;
  /** The draft changed: a command kept for resending no longer says the same. */
  forget: () => void;
  finish: () => void;
  send: (next: Attempt) => void;
};

export function usePaymentConfirmation(
  onRegistered: (payment: RegisteredPayment) => void,
): PaymentConfirmation {
  const pending = useRef(false);
  const attempt = useRef<Attempt | null>(null);
  const proofs = useRef<PendingProof[]>([]);
  const [uncertain, setUncertain] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const [registered, setRegistered] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const finish = createPaymentFinish(trpc.useUtils(), () => {
    if (attempt.current) onRegistered(attempt.current.summary);
  });

  const sendProofs = createProofSender({ proofs, pending, setUploadError, setUploading, finish });

  const mutation = trpc.finance.confirmPayments.useMutation({
    onSuccess: async (result, command) => {
      setRegistered(true);
      setUncertain(false);
      proofs.current = pendingPaymentProofs({ result, command, attempt: attempt.current });
      await sendProofs();
    },
    onError: (error) => {
      pending.current = false;
      if (isSignedOut(error)) {
        setSignedOut(true);
        return;
      }
      const rejected = ["BAD_REQUEST", "CONFLICT", "FORBIDDEN"].includes(error.data?.code ?? "");
      if (rejected) attempt.current = null;
      setUncertain(!rejected);
    },
  });

  return {
    locked: mutation.isPending || uncertain || registered,
    submitting: mutation.isPending || uploading,
    uploading,
    registered,
    uncertain,
    signedOut,
    error: paymentConfirmationError({
      uploadError,
      uncertain,
      mutationError: isSignedOut(mutation.error) ? undefined : mutation.error?.message,
    }),
    isSubmitting: () => pending.current,
    clearError: () => {
      setSignedOut(false);
      mutation.reset();
    },
    forget: () => {
      if (uncertain || registered) return;
      attempt.current = null;
      setSignedOut(false);
    },
    finish,
    send: (next) => {
      if (pending.current) return;
      pending.current = true;
      if (registered) {
        void sendProofs();
        return;
      }
      setSignedOut(false);
      attempt.current ??= next;
      mutation.mutate(attempt.current.command);
    },
  };
}

function createPaymentFinish(
  utils: ReturnType<typeof trpc.useUtils>,
  onRegistered: () => void,
): () => void {
  return () => {
    void utils.finance.invalidate();
    void utils.activity.invalidate();
    onRegistered();
  };
}

function paymentConfirmationError({
  uploadError,
  uncertain,
  mutationError,
}: {
  uploadError: string | null;
  uncertain: boolean;
  mutationError: string | undefined;
}): string | null {
  return (
    uploadError ??
    (uncertain
      ? copyPt.couldNotConfirmResultCheckRecordBeforeChangingReceipt
      : (mutationError ?? null))
  );
}

function pendingPaymentProofs({
  result,
  command,
  attempt,
}: {
  result: { id: string }[];
  command: PaymentOperationInput;
  attempt: Attempt | null;
}): PendingProof[] {
  return result.flatMap((payment, index) => {
    const receipt = command.receipts[index];
    const proof = receipt && attempt?.proofs[receipt.commandId];
    return proof?.file ? [{ id: proof.id, file: proof.file, paymentEntryId: payment.id }] : [];
  });
}

function createProofSender({
  proofs,
  pending,
  setUploadError,
  setUploading,
  finish,
}: {
  proofs: RefObject<PendingProof[]>;
  pending: RefObject<boolean>;
  setUploadError: (error: string | null) => void;
  setUploading: (uploading: boolean) => void;
  finish: () => void;
}): () => Promise<void> {
  return async () => {
    setUploadError(null);
    setUploading(proofs.current.length > 0);
    try {
      while (proofs.current[0]) {
        await uploadPaymentProof(proofs.current[0]);
        proofs.current.shift();
      }
      finish();
    } catch (error_) {
      const message =
        error_ instanceof Error ? error_.message : copyPt.theDispatchHasBeenInterrupted;
      setUploadError(
        formatMessage(copyPt.formatPaymentRecordedTheFileIsStillSelectedResendingIt, message),
      );
    } finally {
      pending.current = false;
      setUploading(false);
    }
  };
}
