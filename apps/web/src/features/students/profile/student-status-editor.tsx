"use client";
import copyPt from "../../../i18n/pt";
import { useState, type ReactElement } from "react";
import { Button, SegmentedControl, SegmentedControlItem, ToastAlert } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { studentStatusSchema, STUDENT_STATUS_LABELS } from "@lazuli/validators";
import { formatBRLFromCents as money } from "~/lib/format";
import { useStaffAccess } from "~/lib/staff-access-context";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import { SelectControl } from "../../classes/form-controls";
import { ContractTerminationDialog } from "./contract-termination-dialog";
import type { StudentProfile } from "./logic";
import styles from "./student-registration.module.css";

type TuitionChoice = "END" | "KEEP";
type Tuition =
  | { kind: "none" | "loading" | "failed" | "hidden" }
  | { kind: "open"; count: number; cents: number; contractId: string };

export function StudentStatusEditor({
  profile,
  onDirtyChange,
  onBusyChange,
  onCancel,
  onSaved,
}: {
  profile: StudentProfile;
  onDirtyChange: (dirty: boolean) => void;
  onBusyChange: (busy: boolean) => void;
  onCancel: () => void;
  onSaved: () => void;
}): ReactElement {
  const [status, setStatus] = useState(profile.contact.status);
  const [choice, setChoice] = useState<TuitionChoice | null>(null);
  const [asked, setAsked] = useState(false);
  const [ending, setEnding] = useState<string | null>(null);
  const utils = trpc.useUtils();
  const change = trpc.students.setStatus.useMutation({
    onMutate: () => onBusyChange(true),
    onSettled: () => onBusyChange(false),
    onSuccess: async () => {
      await Promise.all([utils.students.invalidate(), utils.dashboard.invalidate()]);
      onSaved();
    },
  });
  const choices = profile.availableStatuses.map((value) => ({
    value,
    label: STUDENT_STATUS_LABELS[value],
  }));
  const dirty = status !== profile.contact.status;
  const leaving = dirty && (status === "DROPPED" || status === "SUSPENDED");
  const tuition = useOpenTuition(profile.id, leaving);
  const submit = (): void => {
    if (!dirty || change.isPending || tuition.kind === "loading") return;
    if (tuition.kind === "open" && choice === null) setAsked(true);
    else if (tuition.kind === "open" && choice === "END") setEnding(tuition.contractId);
    else change.mutate({ id: profile.id, status });
  };
  return (
    <>
      <form
        className={styles.editor}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <SelectControl
          name="student-status"
          label={copyPt.status}
          choices={choices}
          value={status}
          onChange={(value) => {
            const next = studentStatusSchema.parse(value);
            setStatus(next);
            setAsked(false);
            onDirtyChange(next !== profile.contact.status);
          }}
        />
        {status === "INACTIVE" && <p>{copyPt.noReturnFromTheStudentOrGuardian}</p>}
        {dirty && ["COMPLETED", "DROPPED", "SUSPENDED"].includes(status) && (
          <p>{copyPt.enrollmentsProgressWillClosedTodayIfEntryWillCancelled}</p>
        )}
        <OpenTuitionQuestion
          tuition={tuition}
          choice={choice}
          missing={asked && choice === null}
          onChoose={setChoice}
        />
        {change.error && <ToastAlert variant="destructive">{change.error.message}</ToastAlert>}
        <div className={styles.editActions}>
          <Button type="button" variant="ghost" disabled={change.isPending} onClick={onCancel}>
            {copyPt.cancel}
          </Button>
          <Button
            type="submit"
            disabled={!dirty || tuition.kind === "loading"}
            loading={change.isPending}
          >
            {tuition.kind === "open" && choice === "END"
              ? copyPt.statusContinueToContract
              : copyPt.saveChanges}
          </Button>
        </div>
      </form>
      {ending && (
        <ContractTerminationDialog
          contractId={ending}
          kind={status === "SUSPENDED" ? "PAUSE" : "WITHDRAWAL"}
          onClose={() => setEnding(null)}
          onDone={onSaved}
        />
      )}
    </>
  );
}

/** Leaving or pausing does not touch the contract, so what is still charged is asked about. */
export function OpenTuitionQuestion({
  tuition,
  choice,
  missing,
  onChoose,
}: {
  tuition: Tuition;
  choice: TuitionChoice | null;
  missing: boolean;
  onChoose: (choice: TuitionChoice) => void;
}): ReactElement | null {
  if (tuition.kind === "none") return null;
  if (tuition.kind === "loading") return <p role="status">{copyPt.statusOpenTuitionLoading}</p>;
  if (tuition.kind !== "open")
    return (
      <p>
        {tuition.kind === "failed" && `${copyPt.statusOpenTuitionFailed} `}
        {copyPt.statusTuitionUnchanged}
      </p>
    );
  return (
    <div className="grid justify-items-start gap-2">
      <strong id="open-tuition-question">
        {tuition.count === 1
          ? formatMessage(copyPt.statusFormatOneOpenTuition, money(tuition.cents))
          : formatMessage(copyPt.statusFormatOpenTuition, tuition.count, money(tuition.cents))}
      </strong>
      <SegmentedControl
        size="sm"
        aria-labelledby="open-tuition-question"
        value={choice}
        onValueChange={(next) => {
          if (next === "END" || next === "KEEP") onChoose(next);
        }}
      >
        <SegmentedControlItem value="END">{copyPt.statusEndContract}</SegmentedControlItem>
        <SegmentedControlItem value="KEEP">{copyPt.statusKeepCharging}</SegmentedControlItem>
      </SegmentedControl>
      {choice && (
        <p>{choice === "END" ? copyPt.statusEndContractHint : copyPt.statusKeepChargingHint}</p>
      )}
      {missing && (
        <p role="alert" className="text-caption text-destructive">
          {copyPt.statusChooseOpenTuition}
        </p>
      )}
    </div>
  );
}

function useOpenTuition(studentId: string, leaving: boolean): Tuition {
  const allowed = useStaffAccess().can("contracts-receivables");
  const summary = trpc.finance.studentSummary.useQuery(
    { studentId },
    { enabled: leaving && allowed, staleTime: 0 },
  );
  if (!leaving) return { kind: "none" };
  if (!allowed) return { kind: "hidden" };
  if (summary.isError) return { kind: "failed" };
  if (!summary.data || summary.isFetching) return { kind: "loading" };
  return openTuition(summary.data.contracts);
}

export function openTuition(
  contracts: RouterOutputs["finance"]["studentSummary"]["contracts"],
): Tuition {
  const open = contracts.flatMap((contract) =>
    contract.schedules
      .filter((row) => row.kind === "TUITION" && row.collection.balanceCents > 0)
      .map(({ collection }) => ({
        contractId: contract.id,
        count: collection.count - collection.paidCount - collection.waivedCount,
        cents: collection.balanceCents,
      })),
  );
  const [first] = open;
  if (!first) return { kind: "none" };
  return {
    kind: "open",
    contractId: first.contractId,
    count: open.reduce((sum, row) => sum + row.count, 0),
    cents: open.reduce((sum, row) => sum + row.cents, 0),
  };
}
