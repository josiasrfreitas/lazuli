"use client";
import copyPt from "../../i18n/pt";
import { useState, type FormEvent, type JSX as ReactJSX } from "react";
import { withdrawSemesterSchema } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { TaskDialog, NarrativeField, useValidation } from "~/features/shared/task-form";
import { useOrganizationRefresh, type OrganizationBoard, type Placement } from "./shared";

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
