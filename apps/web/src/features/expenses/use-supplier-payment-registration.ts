"use client";
import copyPt from "../../i18n/pt";
import { useState } from "react";
import type { RouterOutputs } from "@lazuli/api";
import type { SupplierPaymentInput } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";

export type Payable = RouterOutputs["finance"]["payables"]["rows"][number];

/** Everything needed to send the very same payment again, and to show which one it is. */
export type SupplierPaymentAttempt = {
  input: SupplierPaymentInput;
  attach: boolean;
  rows: Payable[];
};

export function paymentTotal({ allocations }: SupplierPaymentInput): number {
  return allocations.reduce((sum, { amountCents }) => sum + amountCents, 0);
}

type Registration = {
  pending: boolean;
  failure: string;
  /** Sent for an installment now selected, with no answer: it may already be registered. */
  unanswered: SupplierPaymentAttempt | undefined;
  /** The selected balances are from before a payment that had no answer. */
  outdated: boolean;
  submit: (attempt: SupplierPaymentAttempt) => void;
  /** Goes on to a different payment. The unanswered one is kept until that payment is sent. */
  startAnother: () => void;
  reset: () => void;
};

/** Lives above the dialog content, so closing the dialog does not lose the id already sent. */
export function useSupplierPaymentRegistration({
  rows,
  onSaved,
  onConflict,
}: {
  rows: Payable[];
  onSaved: (payment: SupplierPaymentAttempt & { id: string }) => void;
  onConflict: (message: string) => void;
}): Registration {
  const utils = trpc.useUtils();
  const [attempts, setAttempts] = useState<SupplierPaymentAttempt[]>([]);
  /** Installments of every payment that had no answer, kept even after it is settled. */
  const [doubted, setDoubted] = useState<string[]>([]);
  const [putAside, setPutAside] = useState<string[]>([]);
  const save = trpc.finance.recordSupplierPayment.useMutation({
    onSettled: () => {
      void utils.finance.payables.invalidate();
      void utils.finance.supplierPaymentHistory.invalidate();
    },
  });
  function submit(attempt: SupplierPaymentAttempt): void {
    save.mutate(attempt.input, {
      onSuccess: ({ id }) => {
        setAttempts((kept) => kept.filter((item) => !shareInstallment(item.rows, attempt.rows)));
        onSaved({ ...attempt, id });
      },
      onError: (error) => {
        const code = error.data?.code;
        // The server looks for the id before anything else, so these mean it is not registered.
        if (code === "CONFLICT" || code === "BAD_REQUEST")
          setAttempts((kept) =>
            kept.filter((item) => item.input.paymentId !== attempt.input.paymentId),
          );
        // Refused at the door: says nothing about an earlier send of the same payment.
        else if (code !== "UNAUTHORIZED" && code !== "FORBIDDEN") {
          setAttempts((kept) => [
            ...kept.filter((item) => !shareInstallment(item.rows, attempt.rows)),
            attempt,
          ]);
          setDoubted((ids) => [...ids, ...attempt.rows.map((row) => row.id)]);
        }
        if (code === "CONFLICT") onConflict(error.message);
      },
    });
  }
  const unanswered = attempts.find(
    ({ input, rows: sent }) => !putAside.includes(input.paymentId) && shareInstallment(sent, rows),
  );
  return {
    pending: save.isPending,
    failure: registrationFailure(save.error),
    unanswered,
    outdated: !unanswered && rows.some(({ id }) => doubted.includes(id)),
    submit,
    startAnother: () => {
      save.reset();
      if (unanswered) setPutAside((ids) => [...ids, unanswered.input.paymentId]);
    },
    reset: () => {
      save.reset();
      setPutAside([]);
    },
  };
}

function shareInstallment(first: Payable[], second: Payable[]): boolean {
  return first.some(({ id }) => second.some((row) => row.id === id));
}

function registrationFailure(
  error: ReturnType<typeof trpc.finance.recordSupplierPayment.useMutation>["error"],
): string {
  if (!error) return "";
  const code = error.data?.code;
  return code === "CONFLICT" || code === "BAD_REQUEST"
    ? error.message
    : copyPt.couldNotConfirmPaymentTryAgain;
}
