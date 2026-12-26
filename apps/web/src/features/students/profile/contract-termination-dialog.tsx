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
import { TerminationView } from "./contract-termination-view";

type DialogProps = {
  contractId: string;
  /** What staff already said happened, when they come from the student's status. */
  kind?: ContractTerminationKind | undefined;
  onClose: () => void;
  onDone?: (() => void) | undefined;
};

/** Ends a contract, for good or for a pause, choosing which overdue installments are charged. */
export function ContractTerminationDialog({ contractId, ...props }: DialogProps): ReactElement {
  const preview = trpc.finance.previewTermination.useQuery(
    { contractId },
    { retry: false, refetchOnWindowFocus: false },
  );
  const refresh = (): void => void preview.refetch();
  if (preview.data)
    return (
      <TerminationForm
        key={preview.data.version}
        {...props}
        preview={preview.data}
        onRefresh={refresh}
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
  onClose,
  onDone,
  onRefresh,
}: Omit<DialogProps, "contractId"> & {
  preview: TerminationPreview;
  onRefresh: () => void;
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
      onClose();
      onDone?.();
    },
  });
  const amounts = terminationAmounts(preview, state.draft);
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (mutation.isPending) return;
    const { input, errors } = validateTermination(preview, { draft: state.draft, amounts });
    if (!input) {
      state.setErrors(errors);
      return;
    }
    if (state.review) mutation.mutate(input);
    else state.setReview(true);
  };
  return (
    <TerminationView
      {...{ preview, state, amounts, onClose, onRefresh }}
      onSubmit={submit}
      onReset={mutation.reset}
      pending={mutation.isPending}
      mutationError={mutation.error?.message}
    />
  );
}
