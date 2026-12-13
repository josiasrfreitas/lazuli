"use client";
import copyPt from "../../i18n/pt";
import type { FormEvent, JSX as ReactJSX } from "react";
import { ArrowDown } from "lucide-react";
import { FormationProgress } from "./page-loading";
import { responseLabels } from "./confirmation";
import { useState } from "react";
import { z, withdrawSemesterSchema } from "@lazuli/validators";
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
import { TaskDialog, NarrativeField, useValidation } from "~/features/shared/task-form";
import { RecordState } from "~/features/class-records/shared";
import {
  dateOnly,
  modes,
  useOrganizationRefresh,
  type Placement,
  type OrganizationBoard,
} from "./shared";
type ReasonProps = {
  action: "withdraw";
  row: Pick<Placement, "id" | "version" | "studentId" | "studentName">;
  board: OrganizationBoard;
  onClose: () => void;
};

type ReasonFormState = {
  reason: string;
  pending: boolean;
  error: string | undefined;
  bodyRef: ReturnType<typeof useValidation>["body"];
  reasonError: string | undefined;
  submit: (event: FormEvent<HTMLFormElement>) => void;
  changeReason: (value: string) => void;
};

export function ReasonDialog(props: ReasonProps): ReactJSX.Element {
  const form = useReasonForm(props);
  return (
    <ReasonDialogView
      action={props.action}
      studentName={props.row.studentName}
      onClose={props.onClose}
      form={form}
    />
  );
}

function useReasonForm({ row, onClose }: ReasonProps): ReasonFormState {
  const [reason, setReason] = useState("");
  const validation = useValidation();
  const refresh = useOrganizationRefresh();
  const options = {
    onSuccess: async () => {
      await refresh();
      onClose();
    },
  };
  const withdraw = trpc.semesterOrganization.withdraw.useMutation(options);
  const mutation = withdraw;
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (mutation.isPending) return;
    const values = validation.validate(withdrawSemesterSchema, {
      id: row.id,
      version: row.version,
      reason,
    });
    if (values) withdraw.mutate(values);
  };
  const changeReason = (value: string): void => {
    setReason(value);
    validation.clear("reason");
  };
  return {
    reason,
    pending: mutation.isPending,
    error: mutation.error?.message,
    bodyRef: validation.body,
    reasonError: validation.errors.reason,
    submit,
    changeReason,
  };
}

function ReasonDialogView({
  action,
  studentName,
  onClose,
  form,
}: {
  action: "withdraw";
  studentName: string;
  onClose: () => void;
  form: ReasonFormState;
}): ReactJSX.Element {
  return (
    <TaskDialog
      title={copyPt.undoPublication}
      description={studentName}
      formId="semester-reason"
      firstField="semester-reason-text"
      submitLabel={copyPt.undoPublication}
      pending={form.pending}
      onClose={onClose}
      error={form.error}
      bodyRef={form.bodyRef}
    >
      <form id="semester-reason" noValidate className="grid gap-4 pt-4" onSubmit={form.submit}>
        <p className="text-caption text-muted-foreground">
          {action === "withdraw"
            ? copyPt.futureEntryItsDepartureFromOriginWillReturnPreparation
            : copyPt.proposalsDependTheseTimesWillNeedFurtherConfirmation}
        </p>
        <NarrativeField
          name="semester-reason-text"
          label={copyPt.reason}
          placeholder={copyPt.explainWhatChangedAndTheNextReferral}
          value={form.reason}
          onChange={form.changeReason}
          error={form.reasonError}
        />
      </form>
    </TaskDialog>
  );
}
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
