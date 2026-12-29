import { useState } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { toastManager } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import {
  sameSchedule,
  type RestructureInput,
  type ScheduleSource,
} from "./contract-schedule-model";
import type { RecordedTerms } from "./contract-terms-model";

export type ContractPreview = RouterOutputs["finance"]["previewContractRestructure"];
export type ContractReview = {
  preview: ContractPreview;
  input: RestructureInput;
  /** A retry of the same review never applies twice. */
  commandId: string;
};
/** What the screen was filled from. Terms are null where they are not edited. */
export type ContractBase = { source: ScheduleSource; terms: RecordedTerms | null };
export type ContractChange = {
  review: ContractReview | null;
  /** Null when the server refused; the reason is in `error`. */
  prepare: (input: RestructureInput) => Promise<ContractReview | null>;
  save: (review: ContractReview, reason: string) => void;
  back: () => void;
  /** The contract read again now, whatever the cache holds. */
  current: (base: ContractBase) => Promise<ContractBase>;
  /** The contract as it is now, when someone else changed it after `base` was read. */
  conflict: ContractBase | null;
  pending: boolean;
  error: string | undefined;
};

const isSame = (before: ContractBase, now: ContractBase): boolean =>
  sameSchedule(before.source, now.source) &&
  JSON.stringify(before.terms) === JSON.stringify(now.terms);

/** Everything that shows money of a contract is read again. */
function useRefresh(): () => Promise<void[]> {
  const utils = trpc.useUtils();
  return () =>
    Promise.all([
      utils.finance.invalidate(),
      utils.students.invalidate(),
      utils.dashboard.invalidate(),
    ]);
}

function useCurrent(contractId: string): ContractChange["current"] {
  const utils = trpc.useUtils();
  return async ({ terms: edited }) => {
    const input = { contractId };
    const options = { staleTime: 0 };
    const [source, terms] = await Promise.all([
      utils.finance.contractRestructureSchedule.fetch(input, options),
      edited && utils.finance.contractTerms.fetch(input, options),
    ]);
    return { source, terms };
  };
}

/** What was previewed, exactly as it was. */
const confirmed = ({
  preview,
  input,
  commandId,
}: ContractReview): RestructureInput & { version: string; commandId: string } => ({
  ...input,
  version: preview.version,
  commandId,
});

/** Every change to a contract's installments or terms: preview, then confirm that same preview. */
export function useContractChange(
  contractId: string,
  { base, saved, onSaved }: { base: ContractBase | null; saved: string; onSaved: () => void },
): ContractChange {
  const utils = trpc.useUtils();
  const refreshAll = useRefresh();
  const current = useCurrent(contractId);
  const [review, setReview] = useState<ContractReview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [conflict, setConflict] = useState<ContractBase | null>(null);
  const confirm = trpc.finance.confirmContractRestructure.useMutation({
    onSuccess: async () => {
      await refreshAll();
      toastManager.add({ title: saved, type: "success" });
      onSaved();
    },
    onError: async (refusal) => {
      if (refusal.data?.code !== "CONFLICT" || !base) return;
      setLoading(true);
      try {
        setConflict(await current(base));
      } catch (error_) {
        setError(error_ instanceof Error ? error_.message : String(error_));
      } finally {
        setLoading(false);
      }
    },
  });
  async function prepare(input: RestructureInput): Promise<ContractReview | null> {
    setError(undefined);
    confirm.reset();
    setLoading(true);
    try {
      // Edits made over an old schedule would be refused, or worse, mean something else.
      const now = base && (await current(base));
      if (now && !isSame(base, now)) {
        setConflict(now);
        return null;
      }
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
    save: (reviewed, reason) =>
      confirm.mutate({
        contractId,
        ...confirmed(reviewed),
        ...(reason.trim() && { reason: reason.trim() }),
      }),
    conflict,
    current,
    back: () => {
      setReview(null);
      setConflict(null);
      setError(undefined);
      confirm.reset();
    },
    pending: loading || confirm.isPending,
    error: conflict ? undefined : (error ?? confirm.error?.message),
  };
}
