"use client";
import copyPt from "../../../i18n/pt";
import { useState, type ReactElement } from "react";
import { Button, ToastAlert } from "@lazuli/ui";
import { studentStatusSchema, STUDENT_STATUS_LABELS } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { SelectControl } from "../../classes/form-controls";
import { ContractTerminationDialog } from "./contract-termination-dialog";
import type { StudentProfile } from "./logic";
import { NoClassNotice } from "./no-class-notice";
import { OpenTuitionQuestion, useTuitionDecision } from "./open-tuition-question";
import styles from "./student-registration.module.css";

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
  const utils = trpc.useUtils();
  const change = trpc.students.setStatus.useMutation({
    onMutate: () => onBusyChange(true),
    onSettled: () => onBusyChange(false),
    onSuccess: async () => {
      await Promise.all([utils.students.invalidate(), utils.dashboard.invalidate()]);
      onSaved();
    },
  });
  const dirty = status !== profile.contact.status;
  const { ending, setEnding, ...decision } = useTuitionDecision(
    profile.id,
    dirty && (status === "DROPPED" || status === "SUSPENDED"),
  );
  return (
    <>
      <form
        className={styles.editor}
        onSubmit={(event) => {
          event.preventDefault();
          if (dirty && !change.isPending)
            decision.answer(() => change.mutate({ id: profile.id, status }));
        }}
      >
        <SelectControl
          name="student-status"
          label={copyPt.status}
          choices={statusChoices(profile)}
          value={status}
          onChange={(value) => {
            const next = studentStatusSchema.parse(value);
            setStatus(next);
            onDirtyChange(next !== profile.contact.status);
          }}
        />
        <StatusConsequence status={status} dirty={dirty} />
        {status === "ACTIVE" && (
          <NoClassNotice
            studentId={profile.id}
            unsaved={dirty}
            pending={change.isPending}
            onSave={(placed) =>
              change.mutate({ id: profile.id, status }, { onSuccess: () => placed() })
            }
            onLeave={onCancel}
          />
        )}
        <OpenTuitionQuestion {...decision} />
        {change.error && <ToastAlert variant="destructive">{change.error.message}</ToastAlert>}
        <div className={styles.editActions}>
          <Button type="button" variant="ghost" disabled={change.isPending} onClick={onCancel}>
            {copyPt.cancel}
          </Button>
          <Button
            type="submit"
            disabled={!dirty || decision.tuition.kind === "loading"}
            loading={change.isPending}
          >
            {decision.endsContract ? copyPt.statusContinueToContract : copyPt.saveChanges}
          </Button>
        </div>
      </form>
      {ending && (
        <EndingContract
          {...{ status, onSaved }}
          contractId={ending}
          onClose={() => setEnding(null)}
        />
      )}
    </>
  );
}

function StatusConsequence({
  status,
  dirty,
}: {
  status: StudentProfile["contact"]["status"];
  dirty: boolean;
}): ReactElement | null {
  if (status === "INACTIVE") return <p>{copyPt.noReturnFromTheStudentOrGuardian}</p>;
  if (!dirty) return null;
  if (status === "SUSPENDED")
    return <p>{copyPt.enrollmentsProgressWillClosedTodayIfEntryWillCancelled}</p>;
  return status === "COMPLETED" || status === "DROPPED" ? (
    <p>{copyPt.statusEnrollmentsAndEntriesEnd}</p>
  ) : null;
}

function EndingContract({
  status,
  contractId,
  onClose,
  onSaved,
}: {
  status: StudentProfile["contact"]["status"];
  contractId: string;
  onClose: () => void;
  onSaved: () => void;
}): ReactElement {
  return (
    <ContractTerminationDialog
      contractId={contractId}
      kind={status === "SUSPENDED" ? "PAUSE" : "WITHDRAWAL"}
      onClose={onClose}
      onDone={onSaved}
    />
  );
}

function statusChoices(profile: StudentProfile): { value: string; label: string }[] {
  return profile.availableStatuses.map((value) => ({
    value,
    label: STUDENT_STATUS_LABELS[value],
  }));
}
