"use client";
import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import { useState } from "react";
import { CalendarDays, X } from "lucide-react";
import {
  ToastAlert,
  Button,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  InlineSkeleton,
} from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { PlacementSchedule } from "./placement-schedule";
import { PlacementVisit } from "./placement-visit-details";
import { dateLabel, type Candidate } from "./labels";
import { placementStatus } from "./placement-state";
import styles from "./placement-review.module.css";

export function PlacementAssessment({ candidate }: { candidate: Candidate }): ReactJSX.Element {
  const [scheduling, setScheduling] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const visits = candidate.visits.filter((row) => row.kind === "PLACEMENT");
  return (
    <section className={styles.section}>
      <h2>{copyPt.placementTest}</h2>
      {visits.map((visit) => (
        <Button key={visit.id} variant="secondary" onClick={() => setSelected(visit.id)}>
          {dateLabel(visit.date)} · {placementStatus(visit).label}
        </Button>
      ))}
      {candidate.status === "WAITING" && !visits.some((row) => row.status === "SCHEDULED") && (
        <Button variant="secondary" onClick={() => setScheduling(true)}>
          <CalendarDays />
          {copyPt.schedulePlacementTest}
        </Button>
      )}
      {selected && (
        <PlacementVisitDialog
          candidateId={candidate.id}
          visitId={selected}
          onClose={() => setSelected(null)}
        />
      )}
      {scheduling && (
        <PlacementSchedule candidate={candidate} onClose={() => setScheduling(false)} />
      )}
    </section>
  );
}

export function PlacementVisitDialog({
  candidateId,
  visitId,
  onClose,
  initialUpload = false,
}: {
  candidateId: string;
  visitId: string;
  onClose: () => void;
  initialUpload?: boolean;
}): ReactJSX.Element {
  const query = trpc.admissions.byId.useQuery({ id: candidateId });
  const visit = query.data?.visits.find((row) => row.id === visitId);
  if (visit && query.data)
    return (
      <PlacementVisit
        key={visit.id}
        visit={visit}
        person={query.data.fullName}
        editable={visitEditable({
          status: query.data.status,
          hasStudent: Boolean(query.data.studentId),
          hasStage: Boolean(visit.assessment?.stageId),
        })}
        initialUpload={initialUpload}
        onClose={onClose}
      />
    );
  return (
    <PendingVisitDialog
      person={query.data?.fullName}
      error={query.error?.message}
      retry={() => void query.refetch()}
      onClose={onClose}
    />
  );
}

function visitEditable({
  status,
  hasStudent,
  hasStage,
}: {
  status: string;
  hasStudent: boolean;
  hasStage: boolean;
}): boolean {
  return status === "WAITING" || (status === "ENROLLED" && hasStudent && !hasStage);
}

function PendingVisitDialog({
  person,
  error,
  retry,
  onClose,
}: {
  person: string | undefined;
  error: string | undefined;
  retry: () => void;
  onClose: () => void;
}): ReactJSX.Element {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent className="max-h-[calc(100dvh-2rem)] md:max-w-xl">
          <DialogHeader>
            <DialogTitle>{copyPt.placementTest}</DialogTitle>
            <DialogDescription>{person ?? copyPt.leadAppointment}</DialogDescription>
          </DialogHeader>
          <DialogBody>
            {error ? (
              <ToastAlert variant="destructive">
                {error}
                <Button variant="ghost" onClick={retry}>
                  {copyPt.tryAgain2}
                </Button>
              </ToastAlert>
            ) : (
              <PlacementSkeleton />
            )}
          </DialogBody>
          <DialogFooter className="mt-4 flex flex-row justify-end gap-3 border-t border-border pt-4 max-sm:[&>button]:min-h-11 max-sm:[&>button]:min-w-0 max-sm:[&>button]:flex-1 max-sm:[&>button]:whitespace-normal max-sm:[&>button]:px-3">
            <Button variant="secondary" onClick={onClose}>
              <X />
              {copyPt.close}
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

/** The appointment drawn in its loaded shape: when and how, the test proof, the correction. */
function PlacementSkeleton(): ReactJSX.Element {
  return (
    <div className={styles.body} aria-busy="true">
      <p className="sr-only" role="status">
        {copyPt.loadingAppointment}
      </p>
      <div className="flex items-start justify-between gap-4" aria-hidden="true">
        <div className="grid gap-2.5 pt-0.5">
          <InlineSkeleton className="h-3.5 w-36" />
          <InlineSkeleton className="h-3 w-20" />
        </div>
        <InlineSkeleton shape="block" className="h-5 w-17" />
      </div>
      <div
        className="grid justify-items-start gap-3 rounded-lg border border-dashed border-border p-5"
        aria-hidden="true"
      >
        <InlineSkeleton shape="block" className="size-6" />
        <InlineSkeleton className="h-4 w-44" />
        <InlineSkeleton className="h-3 w-full" />
        <InlineSkeleton className="h-3 w-1/3" />
        <InlineSkeleton shape="block" className="mt-1 h-8 w-32 rounded-md" />
      </div>
      <div className="grid gap-2.5 border-t border-border pt-5" aria-hidden="true">
        <InlineSkeleton className="h-3.5 w-52" />
        <InlineSkeleton shape="block" className="h-control-sm w-full rounded-md" />
      </div>
    </div>
  );
}
