import copyPt from "../../../i18n/pt";
import type { FormEvent, ReactElement } from "react";
import { ArrowRight, Info, RefreshCw, TriangleAlert } from "lucide-react";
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
};
export type TerminationStep = { current: number; total: number };
type ViewProps = TerminationViewProps & {
  step?: TerminationStep | undefined;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onReset: () => void;
  onRefresh: () => void;
  pending: boolean;
  /** Reading the contract again after it changed. */
  refreshing: boolean;
  failure: string | undefined;
};

export function TerminationView(props: ViewProps): ReactElement {
  const { preview, state, pending } = props;
  const { review, draft } = state;
  const confirmed =
    state.acknowledged && state.confirmationName.trim() === preview.studentName.trim();
  return (
    <TaskDialog
      title={copyPt.terminationTitle}
      description={describe(preview.studentName, props.step)}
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
      submitDisabled={props.refreshing || (review && !confirmed)}
      bodyRef={state.bodyRef}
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

function describe(studentName: string, step: TerminationStep | undefined): string {
  const description = formatMessage(copyPt.terminationFormatDescription, studentName);
  return step
    ? formatMessage(copyPt.statusFormatContractStep, step.current, step.total, description)
    : description;
}

function confirmLabel(kind: TerminationState["draft"]["kind"]): string {
  return kind === "PAUSE" ? copyPt.terminationConfirmPause : copyPt.terminationConfirmWithdrawal;
}

export function TerminationFormBody({
  onSubmit,
  onRefresh,
  failure,
  pending,
  refreshing,
  ...props
}: Omit<ViewProps, "onClose" | "onReset" | "step">): ReactElement {
  return (
    <form id="contract-termination" noValidate className="grid gap-4" onSubmit={onSubmit}>
      <Alert variant="info" role="note">
        <AlertIcon>
          <Info />
        </AlertIcon>
        <AlertContent>
          <AlertTitle>{copyPt.terminationEffect}</AlertTitle>
          <AlertDescription>{copyPt.terminationEffectDetail}</AlertDescription>
        </AlertContent>
      </Alert>
      <fieldset
        disabled={pending}
        className="grid items-start gap-6 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]"
      >
        {props.state.review ? <TerminationReview {...props} /> : <TerminationEdit {...props} />}
        <TerminationSummary {...props} />
      </fieldset>
      {refreshing && (
        <p role="status" className="text-caption text-muted-foreground">
          {copyPt.terminationRefreshing}
        </p>
      )}
      {failure && !refreshing && (
        <Alert variant="destructive">
          <AlertDescription>{failure}</AlertDescription>
          <Button type="button" variant="secondary" size="sm" onClick={onRefresh}>
            <RefreshCw aria-hidden="true" /> {copyPt.updatePriorToHit}
          </Button>
        </Alert>
      )}
    </form>
  );
}
