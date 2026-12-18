"use client";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement } from "react";
import { Field, Input, Label } from "@lazuli/ui";
import { TaskDialog } from "~/features/shared/task-form";
import styles from "./organization.module.css";
import { trpc } from "~/lib/trpc";
import { useOrganizationRefresh, type OrganizationBoard } from "~/features/class-formation/shared";

type Props = {
  board: OrganizationBoard;
  onClose: () => void;
  onFeedback: (message: string) => void;
};
export function RiskLimitDialog({ board, onClose, onFeedback }: Props): ReactElement {
  const previous = board.semester.formationRiskLimit;
  const [limit, setLimit] = useState(String(previous));
  const refresh = useOrganizationRefresh();
  const mutation = trpc.semesterOrganization.riskLimit.useMutation({
    onSuccess: async () => {
      await refresh();
      onFeedback(copyPt.upToDateStudentLimit);
      onClose();
    },
  });
  return (
    <TaskDialog
      compactHeader
      size="compact"
      title={copyPt.classAlertAtRisk}
      description={board.semester.name}
      firstField="formation-limit"
      formId="formation-risk"
      submitLabel="Salvar limite"
      pending={mutation.isPending}
      error={mutation.error?.message}
      onClose={onClose}
    >
      <form
        id="formation-risk"
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!mutation.isPending)
            mutation.mutate({ semesterId: board.semester.id, previous, limit: Number(limit) });
        }}
      >
        <RiskLimitField value={limit} onChange={setLimit} />
        <p className={styles.small}>{copyPt.classesFewerStudentsThanLimitAppearIfClassContinues}</p>
      </form>
    </TaskDialog>
  );
}
export function RiskLimitField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}): ReactElement {
  return (
    <Field>
      <Label htmlFor="formation-limit">{copyPt.howManyStudentsConfirmedClassOrPreConfirmed}</Label>
      <Input
        id="formation-limit"
        name="formation-limit"
        className="max-w-24"
        type="number"
        required
        min={1}
        max={50}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}
