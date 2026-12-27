"use client";
import { useState, type FormEvent, type ReactElement } from "react";
import { Button, Checkbox, Field, FieldDescription, FieldError, Label } from "@lazuli/ui";
import type { FinanceInstallmentRow } from "@lazuli/validators";
import { formatDateOnlyBR } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import copyPt from "../../../i18n/pt";
import { FinancialDialogLoading } from "~/features/financial-treatments/financial-dialog-loading";
import { ChargeFormFooter } from "./charge-form-parts";
import {
  isDateOnly,
  moveDue,
  scheduleInput,
  scheduleSummary,
  startSchedule,
  type ScheduleLine,
  type ScheduleSource,
} from "./contract-schedule-model";
import { RestructureWarnings } from "./contract-restructure-review";
import { ConflictNotice, RefreshedNotice } from "./contract-conflict";
import { DateField, focusUnsettledDate } from "./date-field";
import { MoneyField } from "./money-field";
import { RecordDialog, RecordDialogBody, useArrivalFocus } from "./record-dialog";
import { useContractChange } from "./use-contract-change";
import styles from "./charge-form.module.css";

const FORM_ID = "installment-edit";

type Props = {
  row: FinanceInstallmentRow;
  contract: { id: string };
  today: string;
  onClose: () => void;
};

/** One tuition installment: its amount, and its date with the ones that follow it. */
export function InstallmentDialog(props: Props): ReactElement {
  const { row, contract, onClose } = props;
  const [busy, setBusy] = useState(false);
  // Amounts owed change with payments and with the day, so a cached schedule is never edited.
  const schedule = trpc.finance.contractRestructureSchedule.useQuery(
    { contractId: contract.id },
    { retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: false },
  );
  const line = schedule.data?.rows.some((item) => item.installmentId === row.installmentId);
  return (
    <RecordDialog
      open
      title={copyPt.editInstallment}
      description={`${row.sequenceNumber}ª de ${row.scheduleTotal} · ${formatDateOnlyBR(row.dueDate)}`}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      {schedule.data && line ? (
        <InstallmentForm {...props} opened={schedule.data} onBusy={setBusy} />
      ) : (
        <RecordDialogBody>
          {schedule.isFetching ? (
            <FinancialDialogLoading />
          ) : (
            <p role="alert">
              {schedule.error?.message ?? copyPt.chargeEditLoadFailed}{" "}
              <Button variant="link" size="inline" onClick={() => void schedule.refetch()}>
                {copyPt.tryAgain2}
              </Button>
            </p>
          )}
        </RecordDialogBody>
      )}
    </RecordDialog>
  );
}

function InstallmentForm({
  row,
  contract,
  today,
  opened,
  onClose,
  onBusy,
}: Props & { opened: ScheduleSource; onBusy: (busy: boolean) => void }): ReactElement {
  // Held still while editing: a newer schedule only comes in when staff ask for it.
  const [source, setSource] = useState(opened);
  const [refreshed, setRefreshed] = useState(false);
  const [dueDate, setDueDate] = useState(row.dueDate);
  const [onlyThis, setOnlyThis] = useState(false);
  const start = startSchedule(source.rows);
  const current = start.find((line) => line.key === row.installmentId)!;
  const [cents, setCents] = useState(current.cents);
  const locked = isDateOnly(current.before!);
  const [tried, setTried] = useState(false);
  const change = useContractChange(contract.id, {
    base: { source, terms: null },
    saved: copyPt.installmentSaved,
    onSaved: onClose,
  });
  useArrivalFocus();

  const edited = { key: current.key, dueDate, cents };
  const lines = draftOf(start, { ...edited, onlyThis }, source);
  const together = draftOf(start, { ...edited, onlyThis: false }, source);
  const followed = together.some(
    (line) => line.key !== current.key && line.dueDate !== line.before?.dueDate,
  );
  const summary = scheduleSummary(
    lines,
    source,
    change.review ? change.review.preview.resultingEndsOn : undefined,
  );
  const warned = Boolean(change.review?.preview.warnings.length);

  function refresh(to: ScheduleSource): void {
    const now = startSchedule(to.rows).find((line) => line.key === current.key);
    if (now) {
      if (dueDate === current.dueDate) setDueDate(now.dueDate);
      if (cents === current.cents || isDateOnly(now.before!)) setCents(now.cents);
    }
    setSource(to);
    setRefreshed(true);
    change.back();
  }
  function edit(apply: () => void): void {
    apply();
    change.back();
  }
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setTried(true);
    if (change.pending || change.conflict || focusUnsettledDate(event.currentTarget)) return;
    if (!summary) {
      onClose();
      return;
    }
    if (!cents) return;
    onBusy(true);
    const review = change.review ?? (await change.prepare(scheduleInput(lines, source)));
    onBusy(false);
    // A warning is read before saving; without one there is nothing left to check.
    if (review && (change.review || review.preview.warnings.length === 0))
      change.save(review, summary);
  }
  return (
    <>
      <RecordDialogBody>
        <form id={FORM_ID} noValidate onSubmit={(event) => void submit(event)}>
          <fieldset disabled={change.pending} className={styles.form}>
            <Field name="installment-due">
              <Label htmlFor="installment-due">{copyPt.dueDate}</Label>
              <DateField
                id="installment-due"
                value={dueDate}
                today={today}
                onChange={(iso) => edit(() => setDueDate(iso))}
              />
            </Field>
            <Field name="installment-amount">
              <Label htmlFor="installment-amount">{copyPt.amount}</Label>
              <MoneyField
                id="installment-amount"
                size="sm"
                name="installment-amount"
                value={cents}
                disabled={locked}
                invalid={tried && !cents}
                onValueChange={(next) => edit(() => setCents(next))}
              />
              {locked && <FieldDescription>{copyPt.scheduleAmountLocked}</FieldDescription>}
              <FieldError match={tried && !cents}>{copyPt.enterAValue}</FieldError>
            </Field>
            {followed && (
              <Field name="installment-follow" className={styles.wide}>
                <Label className="flex items-center gap-2">
                  <Checkbox
                    checked={!onlyThis}
                    onCheckedChange={(checked) => edit(() => setOnlyThis(checked !== true))}
                  />
                  {copyPt.scheduleMoveAll}
                </Label>
              </Field>
            )}
          </fieldset>
          {change.conflict && <ConflictNotice onRefresh={() => refresh(change.conflict!.source)} />}
          {refreshed && !change.conflict && <RefreshedNotice lost={[]} />}
          {change.review && <RestructureWarnings warnings={change.review.preview.warnings} />}
        </form>
      </RecordDialogBody>
      <ChargeFormFooter
        formId={FORM_ID}
        submitLabel={warned ? copyPt.scheduleSaveAnyway : copyPt.scheduleSave}
        pending={change.pending}
        error={change.error}
        summary={summary}
      />
    </>
  );
}

function draftOf(
  start: readonly ScheduleLine[],
  change: { key: string; dueDate: string; cents: number | null; onlyThis: boolean },
  source: ScheduleSource,
): ScheduleLine[] {
  return moveDue(start, change, source).map((line) =>
    line.key === change.key ? { ...line, cents: change.cents } : line,
  );
}
