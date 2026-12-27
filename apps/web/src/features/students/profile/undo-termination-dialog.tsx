"use client";
import { useState, type FormEvent, type ReactElement } from "react";
import { RefreshCw, Undo2 } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  InlineSkeleton,
  toastManager,
} from "@lazuli/ui";
import { STUDENT_STATUS_LABELS, type ContractTerminationKind } from "@lazuli/validators";
import { NarrativeField, TaskDialog } from "~/features/shared/task-form";
import { formatBRLFromCents as money } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";

export type UndoReview = RouterOutputs["finance"]["reviewTerminationUndo"];
const FORM_ID = "undo-termination";
const LOADING_LINES = 3;

/** Takes back a termination made by mistake, after showing what returns with the contract. */
export function UndoTerminationDialog({
  contractId,
  kind,
  onClose,
}: {
  contractId: string;
  kind: ContractTerminationKind;
  onClose: () => void;
}): ReactElement {
  const utils = trpc.useUtils();
  const review = trpc.finance.reviewTerminationUndo.useQuery(
    { contractId },
    { staleTime: 0, gcTime: 0, retry: false, refetchOnWindowFocus: false },
  );
  const [reason, setReason] = useState("");
  const pause = kind === "PAUSE";
  const undo = trpc.finance.undoTermination.useMutation({
    onSuccess: async () => {
      await utils.invalidate();
      toastManager.add({
        title: pause ? copyPt.undoPauseDone : copyPt.undoTerminationDone,
        type: "success",
      });
      onClose();
    },
  });
  const { data } = review;
  const ready = data?.blockers.length === 0 && !review.isFetching;
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (ready && !undo.isPending) undo.mutate({ contractId, reason });
  };
  const check = (): void => {
    undo.reset();
    void review.refetch();
  };
  const failure = undo.error ?? review.error;
  return (
    <TaskDialog
      title={pause ? copyPt.undoPauseTitle : copyPt.undoTerminationTitle}
      description={copyPt.undoTerminationDescription}
      onClose={onClose}
      pending={undo.isPending}
      formId={FORM_ID}
      firstField=""
      submitLabel={pause ? copyPt.undoPause : copyPt.undoTermination}
      pendingLabel={copyPt.undoTerminationPending}
      submitIcon={<Undo2 aria-hidden="true" />}
      submitDisabled={!ready}
    >
      <form id={FORM_ID} noValidate className="grid gap-4" onSubmit={submit}>
        {review.isPending && <UndoLoading />}
        {data && <UndoConsequences review={data} />}
        {data?.blockers.length === 0 && (
          <fieldset disabled={undo.isPending}>
            <NarrativeField
              name="undo-termination-reason"
              label={copyPt.undoTerminationReason}
              placeholder={copyPt.undoTerminationReasonPlaceholder}
              rows={2}
              value={reason}
              onChange={setReason}
            />
          </fieldset>
        )}
        {failure && (
          <Alert variant="destructive">
            <AlertDescription>{failure.message}</AlertDescription>
          </Alert>
        )}
        {(failure || data?.blockers.length !== 0) && !review.isPending && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="justify-self-start"
            loading={review.isFetching}
            onClick={check}
          >
            <RefreshCw aria-hidden="true" /> {copyPt.undoTerminationCheckAgain}
          </Button>
        )}
      </form>
    </TaskDialog>
  );
}

function UndoLoading(): ReactElement {
  return (
    <div role="status" aria-busy="true" className="grid gap-3">
      <span className="text-caption text-muted-foreground">{copyPt.undoTerminationLoading}</span>
      {Array.from({ length: LOADING_LINES }, (_value, line) => (
        <InlineSkeleton key={line} aria-hidden="true" className="h-4 w-full" />
      ))}
    </div>
  );
}

/** What stops the undo and how to clear it, or everything that comes back. */
export function UndoConsequences({ review }: { review: UndoReview }): ReactElement {
  if (review.blockers.length > 0)
    return (
      <Alert variant="warning" role="note">
        <AlertTitle>{copyPt.undoTerminationBlocked}</AlertTitle>
        <AlertDescription>
          <ul className="grid gap-2">
            {review.blockers.map((blocker) => (
              <li key={blocker}>{blocker}</li>
            ))}
          </ul>
        </AlertDescription>
      </Alert>
    );
  return (
    <ul className="grid list-disc gap-1.5 pl-5 text-sm">
      {[...chargeLines(review), ...studentLines(review)].map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

function chargeLines({ reopened, settlementCents }: UndoReview): string[] {
  const lines = [copyPt.undoTerminationPaymentsKept];
  if (settlementCents > 0)
    lines.unshift(formatMessage(copyPt.undoTerminationFormatSettlement, money(settlementCents)));
  if (reopened.count > 0)
    lines.unshift(
      reopened.count === 1
        ? formatMessage(copyPt.undoTerminationFormatOneReopened, money(reopened.cents))
        : formatMessage(
            copyPt.undoTerminationFormatReopened,
            reopened.count,
            money(reopened.cents),
          ),
    );
  return lines;
}

function studentLines(review: UndoReview): string[] {
  const { studentStatus, toRepublish } = review;
  return [
    ...(studentStatus
      ? [formatMessage(copyPt.undoTerminationFormatStatus, STUDENT_STATUS_LABELS[studentStatus])]
      : []),
    ...review.classes.map((name) => formatMessage(copyPt.undoTerminationFormatClass, name)),
    ...review.overCapacity.map(({ className, enrolled, capacity }) =>
      formatMessage(copyPt.formatClassOverCapacity, className, enrolled, capacity),
    ),
    ...review.archivedClasses.map((name) =>
      formatMessage(copyPt.undoTerminationFormatArchived, name),
    ),
    ...(toRepublish > 0 ? [copyPt.undoTerminationRepublish] : []),
  ];
}
