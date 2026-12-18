"use client";
import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import { ArrowDown } from "lucide-react";
import { FormationProgress } from "~/features/class-formation/progress";
import { responseLabels } from "./confirmation";
import { z } from "@lazuli/validators";
import {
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
} from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import type { RouterOutputs } from "@lazuli/api";
import { formatDateOnlyBR } from "~/lib/format";
import { RecordState } from "~/features/class-records/shared";
import { dateOnly, modes, type Placement } from "~/features/class-formation/shared";
const actions: Record<string, string> = {
  FORMATION_RESET: copyPt.provisionalDestinationWithdrawnAtTheStartOfTraining,
  INHERITED: copyPt.proposalBroughtFromThePreviousClass,
  CONTINUITY: copyPt.continuityLog,
  CLASS_DISSOLVED: copyPt.classTerminated,
  CHANGE_REQUEST: copyPt.registeredExchangeRequest,
  RETRACT_REQUEST: copyPt.requestForExchangeWithdrawn,
  SCHEDULE_RISK: copyPt.timeChangeRisk,
  RISK: copyPt.signalledExitRisk,
  REVIEW: copyPt.riskOfReEvaluatedExit,
  BLOCK: copyPt.teamSignalledImpedement,
  UNBLOCK: copyPt.impeditionSolved,
  CARRIED_FORWARD: copyPt.pendingBroughtFromThePreviousPeriod,
  ENROLLED: copyPt.enrollmentConfirmed,
  NOT_CONTINUING: copyPt.registeredOutputForTheSemester,
  CONFIRMED_CONTINUITY: copyPt.stayConfirmed,
  PROPOSED: copyPt.proposalCreated,
  REVISED: copyPt.revisedProposal,
  PUBLISHED: copyPt.allocationConfirmed,
  WITHDRAWN: copyPt.undoneAllocation,
  REQUIRES_REVIEW: copyPt.returnedForReview,
  REMOVED: copyPt.proposalWithdrawn,
};
const snapshotSchema = z.object({
  continuity: z.enum(["UNDECIDED", "STAY", "CHANGE", "LEAVING"]).nullish(),
  mode: z.enum(["ENTRY", "CONTINUE", "ADVANCE", "REPEAT"]).optional(),
  notes: z.string().nullable().optional(),
});
type HistoryItem = RouterOutputs["semesterOrganization"]["history"][number];
export function PlacementHistory({
  row,
  onClose,
}: {
  row: Placement;
  onClose: () => void;
}): ReactJSX.Element {
  const query = trpc.semesterOrganization.history.useQuery({ id: row.id });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{copyPt.historyOfTheProposal}</DialogTitle>
            <DialogDescription>{row.studentName}</DialogDescription>
          </DialogHeader>
          <DialogBody>
            {query.isPending ? (
              <FormationProgress label={copyPt.searchingHistory} />
            ) : (
              <RecordState pending={false} error={query.error} retry={() => void query.refetch()} />
            )}
            <ol aria-label={copyPt.fromTheOldestToTheMostRecentRecord} className="grid gap-5 py-4">
              {query.data?.toReversed().map((item, index) => (
                <HistoryRow key={item.id} item={item} followsPrevious={index > 0} />
              ))}
            </ol>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              {copyPt.closeHistory}
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

export function HistoryRow({
  item,
  followsPrevious = false,
}: {
  item: HistoryItem;
  followsPrevious?: boolean;
}): ReactJSX.Element {
  const snapshot = snapshotSchema.safeParse(item.snapshot);
  const response = item.action === "CONTINUITY" && snapshot.success && snapshot.data.continuity;
  return (
    <li className="relative border-l-2 border-border pl-4">
      {followsPrevious && (
        <ArrowDown
          aria-hidden="true"
          className="absolute -top-4 -left-px size-3 -translate-x-1/2 text-muted-foreground"
        />
      )}
      <p className="text-caption font-semibold">
        {response ? responseLabels[response] : (actions[item.action] ?? item.action)}
      </p>
      <p className="mt-1 text-caption text-muted-foreground">
        {formatDateOnlyBR(dateOnly(item.createdAt))} · {item.recordedBy?.name ?? copyPt.system}{" "}
        {copyPt.bulletVersion} {item.version}
      </p>
      <HistoryDetails item={item} details={snapshot.data} />
    </li>
  );
}

function HistoryDetails({
  item,
  details,
}: {
  item: HistoryItem;
  details: z.infer<typeof snapshotSchema> | undefined;
}): ReactJSX.Element {
  return (
    <>
      {details?.mode && <p className="mt-2 text-caption">{modes[details.mode]}</p>}
      {item.reason && <p className="mt-2 text-caption">{item.reason}</p>}
      {details?.notes && <p className="mt-2 text-caption text-muted-foreground">{details.notes}</p>}
    </>
  );
}
