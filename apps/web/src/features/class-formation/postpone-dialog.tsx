"use client";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement } from "react";
import { TaskDialog } from "~/features/shared/task-form";
import { TextControl } from "~/features/classes/form-controls";
import { formatDateOnlyBR, toDateOnlySaoPaulo } from "~/lib/format";
import { maskDateBR, parseDateBR } from "~/lib/masks";
import { trpc } from "~/lib/trpc";
import styles from "./forms.module.css";
import { dateOnly, useOrganizationRefresh, type ClassPlan, type OrganizationBoard } from "./shared";

type Props = {
  plan: ClassPlan;
  board: OrganizationBoard;
  onClose: () => void;
  onFeedback: (message: string) => void;
};
export function PostponeDialog({ plan, board, onFeedback, onClose }: Props): ReactElement {
  const [value, setValue] = useState(""),
    [error, setError] = useState("");
  const refresh = useOrganizationRefresh();
  const mutation = trpc.semesterOrganization.postpone.useMutation({
    onSuccess: async () => {
      await refresh();
      onFeedback(copyPt.theAffectedEntriesReturnedForReview);
      onClose();
    },
  });
  return (
    <TaskDialog
      compactHeader
      size="compact"
      title={copyPt.postponeClassStart}
      description={plan.name}
      firstField="formation-start"
      formId="formation-postpone"
      submitLabel="Adiar início"
      pending={mutation.isPending}
      error={mutation.error?.message}
      onClose={onClose}
    >
      <form
        id="formation-postpone"
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const next = parseDateBR(value);
          if (
            !next ||
            next <= dateOnly(plan.startDate) ||
            next <= toDateOnlySaoPaulo(new Date()) ||
            next > dateOnly(board.semester.endDate)
          ) {
            setError(copyPt.enterFutureDateAfterCurrentStartWithinPeriod);
            return;
          }
          if (!mutation.isPending)
            mutation.mutate({ planId: plan.id, version: plan.version, startsOn: next });
        }}
      >
        <p className={styles.small}>
          {copyPt.expectedStartOn} {formatDateOnlyBR(dateOnly(plan.startDate))}
          {copyPt.entriesScheduledBeforeTheNewDateWillNeedConfirmation}
        </p>
        <PostponedStartField
          value={value}
          error={error}
          onChange={(next) => {
            setValue(next);
            setError("");
          }}
        />
      </form>
    </TaskDialog>
  );
}

export function PostponedStartField({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  error: string;
}): ReactElement {
  return (
    <TextControl
      name="formation-start"
      label={copyPt.newStartDate}
      placeholder={copyPt.ddMmYyyyLabel}
      inputMode="numeric"
      value={value}
      error={error}
      onChange={(raw) => onChange(maskDateBR(raw))}
    />
  );
}
