import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { RefreshCw } from "lucide-react";
import {
  Button,
  Checkbox,
  CurrencyInput,
  Field,
  FieldError,
  Input,
  Label,
  SegmentedControl,
  SegmentedControlItem,
} from "@lazuli/ui";
import { NarrativeField } from "~/features/shared/task-form";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { maskDateBR } from "~/lib/masks";
import { defaultFee, type TerminationPreview } from "./contract-termination-state";
import type { TerminationViewProps } from "./contract-termination-view";

export function TerminationEdit(props: TerminationViewProps): ReactElement {
  const { state } = props;
  return (
    <div className="grid min-w-0 content-start gap-5">
      <KindField {...props} />
      <EffectiveDateField {...props} />
      <OverdueChoices {...props} />
      <AmountFields {...props} />
      <EnrollmentChoices {...props} />
      <NarrativeField
        name="termination-reason"
        label={copyPt.terminationReason}
        rows={2}
        value={state.draft.reason}
        onChange={(reason) => state.change({ reason })}
        placeholder={copyPt.terminationReasonPlaceholder}
        error={state.errors.reason}
      />
    </div>
  );
}

function KindField({ preview, state }: TerminationViewProps): ReactElement {
  const { kind } = state.draft;
  return (
    <Field className="content-start">
      <Label id="termination-kind">{copyPt.terminationKind}</Label>
      <SegmentedControl
        size="sm"
        aria-labelledby="termination-kind"
        value={kind}
        onValueChange={(next) => {
          if (next === "WITHDRAWAL" || next === "PAUSE")
            state.change({ kind: next, fee: defaultFee(preview, next) });
        }}
      >
        <SegmentedControlItem value="WITHDRAWAL">
          {copyPt.terminationKindWithdrawal}
        </SegmentedControlItem>
        <SegmentedControlItem value="PAUSE">{copyPt.terminationKindPause}</SegmentedControlItem>
      </SegmentedControl>
      {kind === "PAUSE" && <Hint>{copyPt.terminationPauseHint}</Hint>}
    </Field>
  );
}

function EffectiveDateField({ preview, state }: TerminationViewProps): ReactElement {
  const fixed = preview.earliestEffectiveDate === preview.today;
  return (
    <DateField
      id="termination-effective-date"
      label={copyPt.terminationEffectiveDate}
      value={state.draft.effectiveDate}
      onChange={(effectiveDate) => state.change({ effectiveDate, charges: undefined })}
      error={state.errors.effectiveDate}
      hint={
        fixed
          ? copyPt.terminationDateToday
          : formatMessage(
              copyPt.terminationFormatDateHint,
              formatDateOnlyBR(preview.earliestEffectiveDate),
            )
      }
    />
  );
}

/** Checked means charged, so the default repeats what the contract says. */
function OverdueChoices({ state, amounts }: TerminationViewProps): ReactElement {
  const { overdue } = amounts;
  const { waivedIds } = state.draft;
  return (
    <fieldset className="grid content-start gap-2">
      <legend className="mb-1 text-sm font-medium">{copyPt.terminationOverdue}</legend>
      {overdue.length === 0 && <Hint>{copyPt.terminationNoOverdue}</Hint>}
      {overdue.length > 0 && (
        <>
          <Hint>{copyPt.terminationOverdueHint}</Hint>
          <div className="grid divide-y rounded-md border">
            {overdue.map((line) => (
              <label key={line.id} className="flex cursor-pointer items-center gap-3 px-3 py-2">
                <Checkbox
                  aria-label={formatMessage(
                    copyPt.terminationFormatChargeLine,
                    formatDateOnlyBR(line.dueDate),
                    money(line.principalCents),
                  )}
                  checked={line.charged}
                  onCheckedChange={(charged) =>
                    state.change({
                      waivedIds: charged
                        ? waivedIds.filter((id) => id !== line.id)
                        : [...waivedIds, line.id],
                      charges: undefined,
                    })
                  }
                />
                <span className="grid flex-1 text-sm">
                  {formatMessage(
                    copyPt.terminationFormatOverdueLine,
                    formatDateOnlyBR(line.dueDate),
                  )}
                  {!line.charged && <Hint>{copyPt.terminationLineWaived}</Hint>}
                </span>
                <span className="text-sm tabular-nums">{money(line.principalCents)}</span>
              </label>
            ))}
          </div>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() =>
            state.change({ waivedIds: overdue.map((line) => line.id), fee: "0", charges: 0 })
          }
        >
          {copyPt.terminationWaiveEverything}
        </Button>
        {waivedIds.length > 0 && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => state.change({ waivedIds: [], charges: undefined })}
          >
            {copyPt.terminationChargeAll}
          </Button>
        )}
      </div>
    </fieldset>
  );
}

function AmountFields({ preview, state, amounts }: TerminationViewProps): ReactElement {
  const { draft, errors, change } = state;
  return (
    <div className="grid gap-2">
      <div className="grid items-start gap-3 sm:grid-cols-3">
        <Field className="content-start">
          <Label htmlFor="termination-fee">{copyPt.finePercent}</Label>
          <Input
            size="sm"
            id="termination-fee"
            name="termination-fee"
            autoComplete="off"
            inputMode="decimal"
            placeholder="0"
            value={draft.fee}
            invalid={Boolean(errors.fee)}
            onChange={(event) => change({ fee: event.target.value })}
          />
          <FieldError match={Boolean(errors.fee)}>{errors.fee}</FieldError>
        </Field>
        <Field className="content-start">
          <Label htmlFor="termination-charges">{copyPt.chargesR}</Label>
          <CurrencyInput
            size="sm"
            id="termination-charges"
            name="termination-charges"
            value={draft.charges === undefined ? amounts.chargesCents : draft.charges}
            onValueChange={(charges) => change({ charges })}
          />
          <FieldError match={Boolean(errors.charges)}>{errors.charges}</FieldError>
        </Field>
        {amounts.settlement.totalCents > 0 && (
          <DateField
            id="termination-due"
            label={copyPt.terminationSettlementDue}
            value={draft.dueDate}
            onChange={(dueDate) => change({ dueDate })}
            error={errors.dueDate}
          />
        )}
      </div>
      <Hint>
        {formatMessage(
          copyPt.terminationFormatFeeHint,
          preview.defaultFeePct.toLocaleString("pt-BR"),
          money(preview.openPrincipalCents),
          money(amounts.settlement.keptChargesCents),
        )}
      </Hint>
    </div>
  );
}

function DateField({
  id,
  label,
  value,
  onChange,
  error,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error: string | undefined;
  hint?: string;
}): ReactElement {
  return (
    <Field className="content-start">
      <Label htmlFor={id}>{label}</Label>
      <Input
        size="sm"
        id={id}
        name={id}
        autoComplete="off"
        inputMode="numeric"
        placeholder="dd/mm/aaaa"
        className="max-w-40"
        value={value}
        invalid={Boolean(error)}
        onChange={(event) => onChange(maskDateBR(event.target.value))}
      />
      <FieldError match={Boolean(error)}>{error}</FieldError>
      {hint && !error && <Hint>{hint}</Hint>}
    </Field>
  );
}

function EnrollmentChoices({
  preview,
  state,
  onRefresh,
}: TerminationViewProps): ReactElement | null {
  const { errors, draft } = state;
  if (preview.enrollments.length === 0) return null;
  return (
    <fieldset
      className="grid content-start gap-1.5"
      aria-describedby={errors.enrollment ? "termination-enrollment-error" : undefined}
    >
      <legend className="mb-1.5 text-sm font-medium">{copyPt.entriesClosing}</legend>
      {preview.enrollments.map((row) => (
        <label key={row.id} className="flex cursor-pointer items-start gap-2 text-sm">
          <Checkbox
            className="mt-0.5"
            aria-label={formatMessage(copyPt.formatEndEnrollment, row.className)}
            invalid={Boolean(errors.enrollment)}
            checked={draft.enrollmentIds.includes(row.id)}
            onCheckedChange={(checked) =>
              state.change({
                enrollmentIds: checked
                  ? [...draft.enrollmentIds, row.id]
                  : draft.enrollmentIds.filter((id) => id !== row.id),
              })
            }
          />
          <span>
            {row.className}
            {row.scheduledChanges && <EnrollmentScheduleWarning row={row} />}
          </span>
        </label>
      ))}
      {errors.enrollment && (
        <p id="termination-enrollment-error" role="alert" className="text-caption text-destructive">
          {errors.enrollment}
        </p>
      )}
      {preview.enrollments.some((row) => row.semesterPublished) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <a
            href="/turmas/formacao"
            target="_blank"
            rel="noreferrer"
            className="text-caption font-medium text-primary underline underline-offset-2"
          >
            {copyPt.reviewNextSemester}
          </a>
          <Button type="button" variant="ghost" size="sm" onClick={onRefresh}>
            <RefreshCw aria-hidden="true" /> {copyPt.updateEntries}
          </Button>
        </div>
      )}
    </fieldset>
  );
}

function EnrollmentScheduleWarning({
  row,
}: {
  row: TerminationPreview["enrollments"][number];
}): ReactElement {
  return (
    <span className="block text-caption text-muted-foreground">
      {row.scheduledExitDate
        ? formatMessage(copyPt.formatDepartureScheduledFor, formatDateOnlyBR(row.scheduledExitDate))
        : copyPt.theresAScheduledChange}
      {row.semesterPublished
        ? " " + copyPt.undoThePublicationInNextSemesterBeforeTermination
        : " " + copyPt.solveTheScheduleBeforeRescinding}
    </span>
  );
}

function Hint({ children }: { children: string }): ReactElement {
  return <span className="block text-caption text-muted-foreground">{children}</span>;
}
