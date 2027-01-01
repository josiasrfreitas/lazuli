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
import { STUDENT_STATUS_LABELS, type ContractEndingKind } from "@lazuli/validators";
import { NarrativeField, TaskDialog } from "~/features/shared/task-form";
import { formatBRLFromCents as money } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";

export type UndoReview = RouterOutputs["finance"]["reviewTerminationUndo"];
const FORM_ID = "undo-termination";
const LOADING_LINES = 3;

type UndoState = {
  review: UndoReview | undefined;
  loading: boolean;
  checking: boolean;
  /** Read, with nothing in the way. */
  ready: boolean;
  pending: boolean;
  failure: string | undefined;
  undo: (reason: string) => void;
  check: () => void;
};

function useUndoTermination({ contractId, kind, onClose }: UndoProps): UndoState {
  const utils = trpc.useUtils();
  const review = trpc.finance.reviewTerminationUndo.useQuery(
    { contractId },
    { staleTime: 0, gcTime: 0, retry: false, refetchOnWindowFocus: false },
  );
  const undo = trpc.finance.undoTermination.useMutation({
    onSuccess: async () => {
      await utils.invalidate();
      toastManager.add({
        title: kind === "PAUSE" ? copyPt.undoPauseDone : copyPt.undoTerminationDone,
        type: "success",
      });
      onClose();
    },
  });
  const ready = review.data?.blockers.length === 0 && !review.isFetching;
  const { message: failure } = undo.error ?? review.error ?? {};
  return {
    review: review.data,
    loading: review.isPending,
    checking: review.isFetching,
    ready,
    pending: undo.isPending,
    // Undoing rereads the contract, which by then has nothing left to undo.
    failure: undo.isPending ? undefined : failure,
    undo: (reason) => {
      if (!review.data || !ready || undo.isPending) return;
      undo.mutate({ contractId, terminationId: review.data.terminationId, reason });
    },
    check: () => {
      undo.reset();
      void review.refetch();
    },
  };
}

const UNDO_TITLES = {
  PAUSE: copyPt.undoPause,
  COMPLETION: copyPt.renewalUndoFinish,
  WITHDRAWAL: copyPt.undoTermination,
};

type UndoProps = { contractId: string; kind: ContractEndingKind; onClose: () => void };

/** Takes back a termination made by mistake, after showing what returns with the contract. */
export function UndoTerminationDialog(props: UndoProps): ReactElement {
  const state = useUndoTermination(props);
  const [reason, setReason] = useState("");
  const title = UNDO_TITLES[props.kind];
  return (
    <TaskDialog
      title={title}
      description={copyPt.undoTerminationDescription}
      onClose={props.onClose}
      pending={state.pending}
      formId={FORM_ID}
      firstField=""
      submitLabel={title}
      pendingLabel={copyPt.undoTerminationPending}
      submitIcon={<Undo2 aria-hidden="true" />}
      submitDisabled={!state.ready}
    >
      <form
        id={FORM_ID}
        noValidate
        className="grid gap-4 pt-2"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          state.undo(reason);
        }}
      >
        {state.loading ? <UndoLoading /> : <UndoBody {...{ state, reason, setReason }} />}
      </form>
    </TaskDialog>
  );
}

function UndoBody({
  state: { review, pending, failure, checking, check },
  reason,
  setReason,
}: {
  state: UndoState;
  reason: string;
  setReason: (reason: string) => void;
}): ReactElement {
  const possible = review?.blockers.length === 0;
  return (
    <>
      {review && <UndoConsequences review={review} />}
      {possible && (
        <fieldset disabled={pending}>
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
          <AlertDescription>{failure}</AlertDescription>
        </Alert>
      )}
      {(failure || !possible) && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="justify-self-start"
          loading={checking}
          onClick={check}
        >
          <RefreshCw aria-hidden="true" /> {copyPt.undoTerminationCheckAgain}
        </Button>
      )}
    </>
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
