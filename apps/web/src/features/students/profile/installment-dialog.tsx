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
import { useContractChange, type ContractChange } from "./use-contract-change";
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

/** Others go along with the new date, unless only this one moves. */
const isFollowed = (
  start: readonly ScheduleLine[],
  edited: Parameters<typeof draftOf>[1],
): boolean =>
  draftOf(start, { ...edited, onlyThis: false }).some(
    (line) => line.key !== edited.key && line.dueDate !== line.before?.dueDate,
  );
const isWarned = ({ review }: ContractChange): boolean => Boolean(review?.preview.warnings.length);
/** Once reviewed, the server has the last word on how far the term goes. */
function summaryOf(
  lines: readonly ScheduleLine[],
  { source, review }: { source: ScheduleSource; review: ContractChange["review"] },
): string {
  return scheduleSummary(
    lines,
    review ? { ...source, newEnd: review.preview.resultingEndsOn } : source,
  );
}

function Notices({
  change: { conflict, review },
  refreshed,
  onRefresh,
}: {
  change: ContractChange;
  refreshed: boolean;
  onRefresh: (to: ScheduleSource) => void;
}): ReactElement {
  return (
    <>
      {conflict && <ConflictNotice onRefresh={() => onRefresh(conflict.source)} />}
      {refreshed && !conflict && <RefreshedNotice lost={[]} />}
      {review && <RestructureWarnings warnings={review.preview.warnings} />}
    </>
  );
}

function InstallmentFields({
  dueDate,
  cents,
  today,
  locked,
  tried,
  onDue,
  onCents,
}: {
  dueDate: string;
  cents: number | null;
  today: string;
  locked: boolean;
  tried: boolean;
  onDue: (iso: string) => void;
  onCents: (cents: number | null) => void;
}): ReactElement {
  return (
    <>
      <Field name="installment-due">
        <Label htmlFor="installment-due">{copyPt.dueDate}</Label>
        <DateField id="installment-due" value={dueDate} today={today} onChange={onDue} />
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
          onValueChange={onCents}
        />
        {locked && <FieldDescription>{copyPt.scheduleAmountLocked}</FieldDescription>}
        <FieldError match={tried && !cents}>{copyPt.enterAValue}</FieldError>
      </Field>
    </>
  );
}
function MoveAll({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (all: boolean) => void;
}): ReactElement {
  return (
    <Field name="installment-follow" render={<div className={styles.wide} />}>
      <Label className="flex items-center gap-2">
        <Checkbox checked={checked} onCheckedChange={(next) => onChange(next === true)} />
        {copyPt.scheduleMoveAll}
      </Label>
    </Field>
  );
}

type FormProps = Props & { opened: ScheduleSource; onBusy: (busy: boolean) => void };
function InstallmentForm(props: FormProps): ReactElement {
  const { row, contract, today, opened, onClose, onBusy } = props;
  // Held still while editing: a newer schedule only comes in when staff ask for it.
  const [{ source, refreshed }, setOver] = useState({ source: opened, refreshed: false });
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

  const { dueDay } = source;
  const edited = { key: current.key, dueDate, cents, dueDay };
  const lines = draftOf(start, { ...edited, onlyThis });
  const summary = summaryOf(lines, { source, review: change.review });

  function refresh(to: ScheduleSource): void {
    const now = startSchedule(to.rows).find((line) => line.key === current.key);
    if (now) {
      if (dueDate === current.dueDate) setDueDate(now.dueDate);
      if (cents === current.cents || isDateOnly(now.before!)) setCents(now.cents);
    }
    setOver({ source: to, refreshed: true });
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
            <InstallmentFields
              {...{ dueDate, cents, today, locked, tried }}
              onCents={(next) => edit(() => setCents(next))}
              onDue={(iso) => edit(() => setDueDate(iso))}
            />
            {isFollowed(start, edited) && (
              <MoveAll checked={!onlyThis} onChange={(all) => edit(() => setOnlyThis(!all))} />
            )}
          </fieldset>
          <Notices change={change} onRefresh={refresh} refreshed={refreshed} />
        </form>
      </RecordDialogBody>
      <ChargeFormFooter
        formId={FORM_ID}
        submitLabel={isWarned(change) ? copyPt.scheduleSaveAnyway : copyPt.scheduleSave}
        pending={change.pending}
        error={change.error}
        summary={summary}
      />
    </>
  );
}

function draftOf(
  start: readonly ScheduleLine[],
  change: Parameters<typeof moveDue>[1] & { cents: number | null },
): ScheduleLine[] {
  return moveDue(start, change).map((line) =>
    line.key === change.key ? { ...line, cents: change.cents } : line,
  );
}
