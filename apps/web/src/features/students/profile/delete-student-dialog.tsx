"use client";
import { useState, type FormEvent, type ReactElement } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  InlineSkeleton,
  toastManager,
} from "@lazuli/ui";
import { studentDeletionSchema } from "@lazuli/validators";
import { NarrativeField } from "~/features/shared/task-form";
import { formatBRLFromCents as money } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { RecordDialog, RecordDialogBody, RecordDialogFooter } from "./record-dialog";

type Preview = RouterOutputs["students"]["previewDeletion"];
const FORM_ID = "delete-student";
const LOADING_LINES = 3;

/** Removes a record created by mistake, after showing everything that leaves with it. */
export function DeleteStudentDialog({
  studentId,
  studentName,
  onClose,
}: {
  studentId: string;
  studentName: string;
  onClose: () => void;
}): ReactElement {
  const preview = trpc.students.previewDeletion.useQuery(
    { id: studentId },
    { staleTime: 0, gcTime: 0, retry: false, refetchOnWindowFocus: false },
  );
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string>();
  const finish = useDeletedStudent({ studentId, studentName });
  const mutation = trpc.students.delete.useMutation({ onSuccess: finish });
  const { data } = preview;
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (!data || mutation.isPending) return;
    const parsed = studentDeletionSchema.safeParse({
      id: studentId,
      version: data.version,
      reason,
    });
    if (parsed.success) mutation.mutate(parsed.data);
    else setReasonError(parsed.error.issues[0]?.message);
  };
  const recheck = (): void => {
    mutation.reset();
    void preview.refetch();
  };
  const ready = data !== undefined && data.payments.count === 0;
  return (
    <RecordDialog
      open
      title={formatMessage(copyPt.deleteStudentFormatTitle, studentName)}
      description={copyPt.deleteStudentDescription}
      onClose={() => {
        if (!mutation.isPending) onClose();
      }}
    >
      <RecordDialogBody>
        {preview.isPending && <DeletionLoading />}
        {preview.error && <DeletionError message={preview.error.message} onRetry={recheck} />}
        {data && (
          <form id={FORM_ID} noValidate className="grid gap-4" onSubmit={submit}>
            <DeletionReview preview={data} />
            {ready && (
              <ReasonField
                disabled={mutation.isPending}
                value={reason}
                error={reasonError}
                onChange={(next) => {
                  setReason(next);
                  setReasonError(undefined);
                }}
              />
            )}
            {mutation.error && <DeletionError message={mutation.error.message} onRetry={recheck} />}
          </form>
        )}
      </RecordDialogBody>
      <DeletionActions ready={ready} pending={mutation.isPending} onClose={onClose} />
    </RecordDialog>
  );
}

function ReasonField({
  disabled,
  ...field
}: {
  disabled: boolean;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}): ReactElement {
  return (
    <fieldset disabled={disabled}>
      <NarrativeField
        {...field}
        name="delete-student-reason"
        label={copyPt.deleteStudentReason}
        placeholder={copyPt.deleteStudentReasonPlaceholder}
        rows={2}
      />
    </fieldset>
  );
}

function DeletionActions({
  ready,
  pending,
  onClose,
}: {
  ready: boolean;
  pending: boolean;
  onClose: () => void;
}): ReactElement {
  return (
    <RecordDialogFooter>
      <Button type="button" variant="secondary" disabled={pending} onClick={onClose}>
        {copyPt.deleteStudentKeep}
      </Button>
      {ready && (
        <Button type="submit" form={FORM_ID} variant="destructive" loading={pending}>
          {pending ? copyPt.deleteStudentPending : copyPt.deleteStudentAction}
        </Button>
      )}
    </RecordDialogFooter>
  );
}

/** Leaves the page that no longer exists and offers the way back in the confirmation. */
function useDeletedStudent({
  studentId,
  studentName,
}: {
  studentId: string;
  studentName: string;
}): () => void {
  const router = useRouter();
  const utils = trpc.useUtils();
  const restore = async (): Promise<void> => {
    try {
      await utils.client.students.restore.mutate({ id: studentId });
      await utils.invalidate();
      toastManager.add({ title: copyPt.deleteStudentRestored, type: "success" });
    } catch (error) {
      toastManager.add({
        title: copyPt.deleteStudentRestoreFailed,
        description: error instanceof Error ? error.message : undefined,
        type: "error",
      });
    }
  };
  return () => {
    // Without refetching: the page still on screen belongs to the deleted student.
    void utils.invalidate(undefined, { refetchType: "none" });
    router.push("/alunos");
    toastManager.add({
      title: formatMessage(copyPt.deleteStudentFormatDone, studentName),
      type: "success",
      actionProps: { children: copyPt.deleteStudentUndo, onClick: () => void restore() },
    });
  };
}

function DeletionLoading(): ReactElement {
  return (
    <div role="status" aria-busy="true" className="grid gap-3">
      <span className="text-caption text-muted-foreground">{copyPt.deleteStudentLoading}</span>
      {Array.from({ length: LOADING_LINES }, (_value, line) => (
        <InlineSkeleton key={line} aria-hidden="true" className="h-4 w-full" />
      ))}
    </div>
  );
}

function DeletionError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}): ReactElement {
  return (
    <Alert variant="destructive">
      <AlertDescription>{message}</AlertDescription>
      <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
        <RefreshCw aria-hidden="true" /> {copyPt.deleteStudentReview}
      </Button>
    </Alert>
  );
}

export function DeletionReview({ preview }: { preview: Preview }): ReactElement {
  const { payments } = preview;
  if (payments.count > 0)
    return (
      <Alert variant="warning" role="note">
        <AlertTitle>{copyPt.deleteStudentBlocked}</AlertTitle>
        <AlertDescription>
          {payments.count === 1
            ? formatMessage(copyPt.deleteStudentFormatBlockedOne, money(payments.cents))
            : formatMessage(
                copyPt.deleteStudentFormatBlocked,
                payments.count,
                money(payments.cents),
              )}
        </AlertDescription>
        <Button
          variant="link"
          size="inline"
          className="justify-self-start"
          nativeButton={false}
          render={<Link href={`/alunos/${preview.studentId}?secao=financeiro`} />}
        >
          {copyPt.deleteStudentGoToFinance}
        </Button>
      </Alert>
    );
  return <AffectedRecords preview={preview} />;
}

function AffectedRecords({ preview }: { preview: Preview }): ReactElement {
  const { openCharges, payers } = preview;
  const charges = formatMessage(
    copyPt.deleteStudentFormatCharges,
    openCharges.count,
    money(openCharges.cents),
  );
  const facts = [
    { label: copyPt.deleteStudentContracts, value: preview.contracts },
    { label: copyPt.deleteStudentCharges, value: openCharges.count > 0 ? charges : 0 },
    { label: copyPt.deleteStudentClasses, value: [...new Set(preview.classes)].join(", ") },
    { label: copyPt.deleteStudentAttendance, value: preview.attendance },
    { label: copyPt.deleteStudentPlacements, value: preview.placements },
    { label: copyPt.deleteStudentAppointments, value: preview.appointments },
    { label: copyPt.deleteStudentLeads, value: preview.leads },
    { label: copyPt.deleteStudentNotes, value: preview.notes },
    { label: copyPt.deleteStudentFiles, value: preview.files },
  ].filter(({ value }) => Boolean(value));
  if (facts.length === 0) return <p className="text-sm">{copyPt.deleteStudentNothingLinked}</p>;
  return (
    <section className="grid gap-3 text-sm" aria-labelledby="delete-student-affected">
      <h3 id="delete-student-affected" className="font-semibold">
        {copyPt.deleteStudentAffected}
      </h3>
      <dl className="grid gap-2">
        {facts.map(({ label, value }) => (
          <div key={label} className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {payers.length > 0 && (
        <p className="text-caption text-muted-foreground">
          {formatMessage(
            payers.length === 1
              ? copyPt.deleteStudentFormatPayers
              : copyPt.deleteStudentFormatManyPayers,
            payers.join(", "),
          )}
        </p>
      )}
    </section>
  );
}
