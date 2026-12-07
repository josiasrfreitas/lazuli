"use client";
import { useState, type ReactElement } from "react";
import { Button, ToastAlert } from "@lazuli/ui";
import { studentStatusSchema, STUDENT_STATUS_LABELS } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { SelectControl } from "../../classes/form-controls";
import type { StudentProfile } from "./logic";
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
  const choices = profile.availableStatuses.map((value) => ({
    value,
    label: STUDENT_STATUS_LABELS[value],
  }));
  const dirty = status !== profile.contact.status;
  return (
    <form
      className={styles.editor}
      onSubmit={(event) => {
        event.preventDefault();
        if (dirty && !change.isPending) change.mutate({ id: profile.id, status });
      }}
    >
      <SelectControl
        name="student-status"
        label="Situação"
        choices={choices}
        value={status}
        onChange={(value) => {
          const next = studentStatusSchema.parse(value);
          setStatus(next);
          onDirtyChange(next !== profile.contact.status);
        }}
      />
      {status === "INACTIVE" && <p>Sem retorno do aluno ou responsável.</p>}
      {dirty && ["COMPLETED", "DROPPED", "SUSPENDED"].includes(status) && (
        <p>
          As matrículas em andamento serão encerradas hoje. Se o aluno ainda não começou, a primeira
          entrada agendada será cancelada.
        </p>
      )}
      {change.error && <ToastAlert variant="destructive">{change.error.message}</ToastAlert>}
      <div className={styles.editActions}>
        <Button type="button" variant="ghost" disabled={change.isPending} onClick={onCancel}>
          Cancelar
        </Button>
        <Button type="submit" disabled={!dirty} loading={change.isPending}>
          Salvar alterações
        </Button>
      </div>
    </form>
  );
}
