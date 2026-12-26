import copyPt from "../../../i18n/pt";
import type { FormEvent, ReactElement } from "react";
import { ArrowRight, RefreshCw, TriangleAlert } from "lucide-react";
import { Alert, AlertContent, AlertDescription, AlertIcon, AlertTitle, Button } from "@lazuli/ui";
import { TaskDialog } from "~/features/shared/task-form";
import { formatMessage } from "../../../i18n/format-message";
import { TerminationEdit } from "./contract-termination-fields";
import { TerminationReview } from "./contract-termination-review";
import type {
  TerminationAmounts,
  TerminationPreview,
  TerminationState,
} from "./contract-termination-state";
import { TerminationSummary } from "./contract-termination-summary";

export type TerminationViewProps = {
  preview: TerminationPreview;
  state: TerminationState;
  amounts: TerminationAmounts;
  onRefresh: () => void;
};
type ViewProps = TerminationViewProps & {
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onReset: () => void;
  pending: boolean;
  mutationError: string | undefined;
};

export function TerminationView(props: ViewProps): ReactElement {
  const { preview, state, pending } = props;
  const { review, draft } = state;
  const confirmed =
    state.acknowledged && state.confirmationName.trim() === preview.studentName.trim();
  return (
    <TaskDialog
      title={copyPt.terminationTitle}
      description={formatMessage(copyPt.terminationFormatDescription, preview.studentName)}
      onClose={props.onClose}
      pending={pending}
      formId="contract-termination"
      firstField="termination-effective-date"
      size="wide"
      layout="termination"
      bodyLayout="termination"
      submitLabel={review ? confirmLabel(draft.kind) : copyPt.terminationReview}
      submitIcon={review ? <TriangleAlert aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
      submitVariant={review ? "destructive" : "primary"}
      submitDisabled={review && !confirmed}
      onBack={
        review
          ? () => {
              state.setReview(false);
              props.onReset();
            }
          : undefined
      }
    >
      <TerminationFormBody {...props} />
    </TaskDialog>
  );
}

function confirmLabel(kind: TerminationState["draft"]["kind"]): string {
  return kind === "PAUSE" ? copyPt.terminationConfirmPause : copyPt.terminationConfirmWithdrawal;
}

export function TerminationFormBody({
  onSubmit,
  mutationError,
  pending,
  ...props
}: Omit<ViewProps, "onClose" | "onReset">): ReactElement {
  return (
    <form id="contract-termination" noValidate className="grid gap-4" onSubmit={onSubmit}>
      <Alert variant="warning" role="note">
        <AlertIcon>
          <TriangleAlert />
        </AlertIcon>
        <AlertContent>
          <AlertTitle>{copyPt.terminationIrreversible}</AlertTitle>
          <AlertDescription>{copyPt.terminationIrreversibleDetail}</AlertDescription>
        </AlertContent>
      </Alert>
      <fieldset
        disabled={pending}
        className="grid items-start gap-6 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]"
      >
        {props.state.review ? <TerminationReview {...props} /> : <TerminationEdit {...props} />}
        <TerminationSummary {...props} />
      </fieldset>
      {mutationError && (
        <Alert variant="destructive">
          <AlertDescription>{mutationError}</AlertDescription>
          <Button type="button" variant="secondary" size="sm" onClick={props.onRefresh}>
            <RefreshCw aria-hidden="true" /> {copyPt.updatePriorToHit}
          </Button>
        </Alert>
      )}
    </form>
  );
}
