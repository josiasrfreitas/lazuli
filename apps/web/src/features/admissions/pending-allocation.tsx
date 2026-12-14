"use client";
import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, UsersRound } from "lucide-react";
import { Button, Hint } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { TaskDialog, NarrativeField } from "~/features/shared/task-form";
import type { Candidate } from "./labels";
import styles from "./lead-workspace.module.css";

const MIN_PENDING_REASON_LENGTH = 3;

export function PendingAllocation({ candidate }: { candidate: Candidate }): ReactJSX.Element {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState(candidate.allocationPendingReason ?? "");
  const [error, setError] = useState("");
  const utils = trpc.useUtils();
  const mutation = trpc.semesterOrganization.pendingLead.useMutation({
    onSuccess: async () => {
      await Promise.all([utils.admissions.invalidate(), utils.semesterOrganization.invalidate()]);
      setOpen(false);
    },
  });
  return (
    <>
      <PendingAllocationTrigger candidate={candidate} onOpen={() => setOpen(true)} />
      {open && (
        <TaskDialog
          compactHeader
          actionSize="sm"
          title={copyPt.allocationPending}
          description={candidate.fullName}
          formId="lead-pending"
          firstField="pending-reason"
          submitLabel="Salvar pendência"
          pending={mutation.isPending}
          error={mutation.error?.message ?? error}
          onClose={() => setOpen(false)}
        >
          <PendingAllocationForm
            candidate={candidate}
            reason={reason}
            pending={mutation.isPending}
            onChange={(value) => {
              setReason(value);
              setError("");
            }}
            onSubmit={() => {
              if (reason.trim().length < MIN_PENDING_REASON_LENGTH) {
                setError(copyPt.enterWhyThisIsPending);
                return;
              }
              if (!mutation.isPending) mutation.mutate({ id: candidate.id, pending: true, reason });
            }}
            onRemove={() => mutation.mutate({ id: candidate.id, pending: false })}
          />
        </TaskDialog>
      )}
    </>
  );
}

function PendingAllocationSummary({ candidate }: { candidate: Candidate }): ReactJSX.Element {
  const pending = Boolean(candidate.allocationPendingAt);
  const reason = pending && candidate.allocationPendingReason;
  return (
    <>
      <h2 id="lead-pending-title">
        {pending && <UsersRound aria-hidden="true" />}
        {pending ? copyPt.allocationPending : copyPt.noClassMeetsTheDeal}
      </h2>
      <p>{pending ? copyPt.pendingAllocationWhere : copyPt.pendingAllocationExplained}</p>
      {reason && <blockquote>{reason}</blockquote>}
    </>
  );
}

function PendingAllocationTrigger({
  candidate,
  onOpen,
}: {
  candidate: Candidate;
  onOpen: () => void;
}): ReactJSX.Element {
  const pending = Boolean(candidate.allocationPendingAt);

  return (
    <section
      className={styles.pending}
      data-state={pending ? "pending" : "idle"}
      aria-labelledby="lead-pending-title"
    >
      <PendingAllocationSummary candidate={candidate} />
      <div className={styles.pendingActions}>
        {pending && (
          <Button
            size="sm"
            variant="secondary"
            nativeButton={false}
            render={<Link href={`/turmas/formacao?leadFormacao=${candidate.id}`} />}
          >
            <ArrowUpRight />
            {copyPt.seeInClassFormation}
          </Button>
        )}
        <Button size="sm" variant={pending ? "ghost" : "secondary"} onClick={onOpen}>
          {pending ? copyPt.editToDo : copyPt.leaveAllocationPending}
        </Button>
        {!pending && (
          <Hint id="leads.pending-allocation" title={copyPt.leaveAllocationPending}>
            <p>{copyPt.hintPendingAllocationWhen}</p>
            <p>{copyPt.hintPendingAllocationWhere}</p>
            <p>{copyPt.hintPendingAllocationUndo}</p>
          </Hint>
        )}
      </div>
    </section>
  );
}

function PendingAllocationForm({
  candidate,
  reason,
  pending,
  onChange,
  onSubmit,
  onRemove,
}: {
  candidate: Candidate;
  reason: string;
  pending: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onRemove: () => void;
}): ReactJSX.Element {
  return (
    <form
      id="lead-pending"
      noValidate
      className="grid gap-4 pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <p className="text-caption text-muted-foreground">
        {copyPt.theLeadWillBeLineClassPeopleSameStage}
      </p>
      <NarrativeField
        name="pending-reason"
        label={copyPt.whatsToStopTheAllocation}
        placeholder={copyPt.noMatchScheduleYouPreferRegularClassEllipsis}
        value={reason}
        onChange={onChange}
      />
      {candidate.allocationPendingAt && (
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={onRemove}>
          {copyPt.removeFromQueue}
        </Button>
      )}
    </form>
  );
}
