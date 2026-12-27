import { useState } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { toastManager } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import type { RestructureInput } from "./contract-schedule-model";

export type ContractPreview = RouterOutputs["finance"]["previewContractRestructure"];
export type ContractReview = {
  preview: ContractPreview;
  input: RestructureInput;
  /** A retry of the same review never applies twice. */
  commandId: string;
};
export type ContractChange = {
  review: ContractReview | null;
  /** Null when the server refused; the reason is in `error`. */
  prepare: (input: RestructureInput) => Promise<ContractReview | null>;
  save: (review: ContractReview, reason: string) => void;
  back: () => void;
  pending: boolean;
  error: string | undefined;
};

/** Every change to a contract's installments or terms: preview, then confirm that same preview. */
export function useContractChange(
  contractId: string,
  { saved, onSaved }: { saved: string; onSaved: () => void },
): ContractChange {
  const utils = trpc.useUtils();
  const [review, setReview] = useState<ContractReview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const confirm = trpc.finance.confirmContractRestructure.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.finance.invalidate(),
        utils.students.invalidate(),
        utils.dashboard.invalidate(),
      ]);
      toastManager.add({ title: saved, type: "success" });
      onSaved();
    },
  });
  async function prepare(input: RestructureInput): Promise<ContractReview | null> {
    setError(undefined);
    confirm.reset();
    setLoading(true);
    try {
      // A cached preview carries an old version and could never be confirmed.
      const preview = await utils.finance.previewContractRestructure.fetch(
        { contractId, ...input },
        { staleTime: 0 },
      );
      const next = { preview, input, commandId: crypto.randomUUID() };
      setReview(next);
      return next;
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : String(error_));
      return null;
    } finally {
      setLoading(false);
    }
  }
  return {
    review,
    prepare,
    save: ({ preview, input, commandId }, reason) =>
      confirm.mutate({
        contractId,
        ...input,
        version: preview.version,
        commandId,
        ...(reason.trim() && { reason: reason.trim() }),
      }),
    back: () => {
      setReview(null);
      setError(undefined);
      confirm.reset();
    },
    pending: loading || confirm.isPending,
    error: error ?? confirm.error?.message,
  };
}
