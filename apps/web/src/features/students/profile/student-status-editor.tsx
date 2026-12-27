"use client";
import copyPt from "../../../i18n/pt";
import { useState, type ReactElement } from "react";
import { Alert, AlertDescription, Button, ToastAlert } from "@lazuli/ui";
import { studentStatusSchema, STUDENT_STATUS_LABELS } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { SelectControl } from "../../classes/form-controls";
import { useEndingContracts } from "./ending-contracts";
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
  const change = useStatusChange({ onBusyChange, onSaved });
  const dirty = status !== profile.contact.status;
  const ending = useEndingContracts({ profile, status, onFinished: onSaved });
  const { answer, ...decision } = useTuitionDecision(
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
            answer({
              keep: () => change.mutate({ id: profile.id, status }),
              end: ending.start,
            });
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
        <SaveFeedback pendingStep={ending.message} failure={change.error?.message} />
        <EditorActions
          pending={change.isPending}
          blocked={!dirty || decision.tuition.kind === "loading"}
          endsContract={decision.endsContract}
          onCancel={onCancel}
        />
      </form>
      {ending.dialog}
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

function useStatusChange({
  onBusyChange,
  onSaved,
}: {
  onBusyChange: (busy: boolean) => void;
  onSaved: () => void;
}): ReturnType<typeof trpc.students.setStatus.useMutation> {
  const utils = trpc.useUtils();
  return trpc.students.setStatus.useMutation({
    onMutate: () => onBusyChange(true),
    onSettled: () => onBusyChange(false),
    onSuccess: async () => {
      await Promise.all([utils.students.invalidate(), utils.dashboard.invalidate()]);
      onSaved();
    },
  });
}

/** What is left to do after a contract ended, or why saving failed. */
function SaveFeedback({
  pendingStep,
  failure,
}: {
  pendingStep: string | null;
  failure: string | undefined;
}): ReactElement {
  return (
    <>
      {pendingStep && (
        <Alert variant="warning">
          <AlertDescription>{pendingStep}</AlertDescription>
        </Alert>
      )}
      {failure && <ToastAlert variant="destructive">{failure}</ToastAlert>}
    </>
  );
}

function EditorActions({
  pending,
  blocked,
  endsContract,
  onCancel,
}: {
  pending: boolean;
  blocked: boolean;
  endsContract: boolean;
  onCancel: () => void;
}): ReactElement {
  return (
    <div className={styles.editActions}>
      <Button type="button" variant="ghost" disabled={pending} onClick={onCancel}>
        {copyPt.cancel}
      </Button>
      <Button type="submit" disabled={blocked} loading={pending}>
        {endsContract ? copyPt.statusContinueToContract : copyPt.saveChanges}
      </Button>
    </div>
  );
}

function statusChoices(profile: StudentProfile): { value: string; label: string }[] {
  return profile.availableStatuses.map((value) => ({
    value,
    label: STUDENT_STATUS_LABELS[value],
  }));
}
