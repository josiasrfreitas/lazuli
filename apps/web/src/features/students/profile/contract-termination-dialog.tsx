"use client";
import copyPt from "../../../i18n/pt";
import type { FormEvent, ReactElement } from "react";
import { RefreshCw } from "lucide-react";
import { Button, toastManager } from "@lazuli/ui";
import type { ContractTerminationKind } from "@lazuli/validators";
import { FinancialDialogLoading } from "~/features/financial-treatments/financial-dialog-loading";
import { TaskDialog } from "~/features/shared/task-form";
import { trpc } from "~/lib/trpc";
import {
  terminationAmounts,
  useTerminationState,
  validateTermination,
  type TerminationPreview,
} from "./contract-termination-state";
import { TerminationView, type TerminationStep } from "./contract-termination-view";

type DialogProps = {
  contractId: string;
  /** What staff already said happened, when they come from the student's status. */
  kind?: ContractTerminationKind | undefined;
  /** Which one this is, when several contracts end in a row. */
  step?: TerminationStep | undefined;
  onClose: () => void;
  /** Takes over after the contract ends; without it the dialog just closes. */
  onDone?: (() => void) | undefined;
};

/** Ends a contract, for good or for a pause, choosing which overdue installments are charged. */
export function ContractTerminationDialog({ contractId, ...props }: DialogProps): ReactElement {
  const preview = trpc.finance.previewTermination.useQuery(
    { contractId },
    { staleTime: 0, retry: false, refetchOnWindowFocus: false },
  );
  const refresh = (): void => void preview.refetch();
  if (preview.data)
    return (
      <TerminationForm
        {...props}
        preview={preview.data}
        onRefresh={refresh}
        refreshing={preview.isFetching}
        refreshError={preview.error?.message}
      />
    );
  return (
    <TaskDialog
      layout="termination"
      bodyLayout="termination"
      size="wide"
      title={copyPt.terminationTitle}
      description={copyPt.terminationLoadingDescription}
      onClose={props.onClose}
      pending={false}
      formId="termination-loading"
      firstField=""
      submitLabel={copyPt.terminationReview}
      submitDisabled
      error={preview.error?.message}
    >
      {preview.isPending ? (
        <FinancialDialogLoading termination />
      ) : (
        <Button variant="secondary" onClick={refresh}>
          <RefreshCw aria-hidden="true" />
          {copyPt.tryAgain2}
        </Button>
      )}
    </TaskDialog>
  );
}

function TerminationForm({
  preview,
  kind,
  step,
  onClose,
  onDone,
  onRefresh,
  refreshing,
  refreshError,
}: Omit<DialogProps, "contractId"> & {
  preview: TerminationPreview;
  onRefresh: () => void;
  refreshing: boolean;
  refreshError: string | undefined;
}): ReactElement {
  const utils = trpc.useUtils();
  const state = useTerminationState(preview, kind);
  const mutation = trpc.finance.confirmTermination.useMutation({
    onSuccess: async (_result, { kind: confirmed }) => {
      await utils.invalidate();
      toastManager.add({
        title:
          confirmed === "PAUSE" ? copyPt.terminationDonePause : copyPt.terminationDoneWithdrawal,
        type: "success",
      });
      (onDone ?? onClose)();
    },
  });
  const amounts = terminationAmounts(preview, state.draft);
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (mutation.isPending || refreshing) return;
    const { input, errors } = validateTermination(preview, { draft: state.draft, amounts });
    if (!input) {
      state.refuse(errors);
      return;
    }
    if (state.review) mutation.mutate(input);
    else state.setReview(true);
  };
  return (
    <TerminationView
      {...{ preview, step, state, amounts, onClose }}
      // The confirmation itself rereads the contract, which by then can no longer be ended.
      refreshing={refreshing && !mutation.isPending}
      onRefresh={() => {
        // The figures may change, so they are reviewed again; what was typed stays.
        mutation.reset();
        state.setReview(false);
        onRefresh();
      }}
      onSubmit={submit}
      onReset={mutation.reset}
      pending={mutation.isPending}
      failure={mutation.isPending ? undefined : (mutation.error?.message ?? refreshError)}
    />
  );
}
