import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { TriangleAlert } from "lucide-react";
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
import { endingEnrollments, type TerminationPreview } from "./contract-termination-state";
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

function KindField({ state }: TerminationViewProps): ReactElement {
  const { kind } = state.draft;
  return (
    <Field className="content-start">
      <Label id="termination-kind">{copyPt.terminationKind}</Label>
      <SegmentedControl
        size="sm"
        aria-labelledby="termination-kind"
        value={kind}
        onValueChange={(next) => {
          if (next === "WITHDRAWAL" || next === "PAUSE") state.change({ kind: next });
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

function EffectiveDateField({ preview, state, amounts }: TerminationViewProps): ReactElement {
  const { lastPaymentOn } = preview;
  const fixed = preview.earliestEffectiveDate === preview.today;
  return (
    <div className="grid gap-1.5">
      <DateField
        id="termination-effective-date"
        label={copyPt.terminationEffectiveDate}
        value={state.draft.effectiveDate}
        onChange={(effectiveDate) => state.change({ effectiveDate })}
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
      {lastPaymentOn && lastPaymentOn > amounts.effectiveDate && (
        <Notice>
          {formatMessage(copyPt.terminationFormatLaterPayment, formatDateOnlyBR(lastPaymentOn))}
        </Notice>
      )}
    </div>
  );
}

/** Checked means charged, so the default repeats what the contract says. */
function OverdueChoices({ preview, state, amounts }: TerminationViewProps): ReactElement {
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
            // Every line, so that another date does not bring a charge back.
            state.change({
              waivedIds: preview.lines.map((line) => line.id),
              feeCents: 0,
              charges: 0,
            })
          }
        >
          {copyPt.terminationWaiveEverything}
        </Button>
        {overdue.some((line) => !line.charged) && (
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
  const { keptChargesCents } = amounts.settlement;
  return (
    <div className="grid gap-2">
      <FeeField {...{ state, amounts }} />
      <div className="grid items-start gap-3 sm:grid-cols-2">
        <Field className="content-start">
          <Label htmlFor="termination-charges">{copyPt.chargesR}</Label>
          <CurrencyInput
            size="sm"
            id="termination-charges"
            name="termination-charges"
            className="max-w-40"
            value={draft.charges === undefined ? amounts.chargesCents : draft.charges}
            onValueChange={(charges) => change({ charges })}
          />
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
      {amounts.chargesCents > keptChargesCents && (
        <Notice>
          {formatMessage(copyPt.terminationFormatChargesAbove, money(keptChargesCents))}
        </Notice>
      )}
      <Hint>
        {formatMessage(
          copyPt.terminationFormatFeeHint,
          preview.defaultFeePct.toLocaleString("pt-BR"),
          money(preview.defaultFeeCents),
          money(preview.openPrincipalCents),
          money(keptChargesCents),
        )}
      </Hint>
    </div>
  );
}

/** Agreed in money; the percentage beside it only says what that amount stands for. */
function FeeField({
  state: { draft, errors, change },
  amounts,
}: Pick<TerminationViewProps, "state" | "amounts">): ReactElement {
  return (
    <Field className="content-start">
      <Label htmlFor="termination-fee">{copyPt.terminationFee}</Label>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <CurrencyInput
          size="sm"
          id="termination-fee"
          name="termination-fee"
          className="max-w-40"
          aria-describedby="termination-fee-share"
          value={draft.feeCents === undefined ? amounts.feeCents : draft.feeCents}
          invalid={Boolean(errors.fee)}
          onValueChange={(feeCents) => change({ feeCents })}
        />
        <span id="termination-fee-share" className="text-caption text-muted-foreground">
          {formatMessage(copyPt.terminationFormatFeeShare, amounts.feePct.toLocaleString("pt-BR"))}
        </span>
      </div>
      <FieldError match={Boolean(errors.fee)}>{errors.fee}</FieldError>
    </Field>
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

function EnrollmentChoices(props: TerminationViewProps): ReactElement | null {
  const { preview, state, amounts } = props;
  if (preview.enrollments.length === 0) return null;
  const ending = endingEnrollments(preview, state.draft);
  const ids = ending.map((row) => row.id);
  return (
    <fieldset className="grid content-start gap-1.5">
      <legend className="mb-1.5 text-sm font-medium">{copyPt.entriesClosing}</legend>
      <Hint>
        {preview.student.otherContract
          ? copyPt.terminationOtherContractHint
          : copyPt.terminationEnrollmentsHint}
      </Hint>
      {preview.enrollments.map((row) => (
        <label key={row.id} className="flex cursor-pointer items-start gap-2 text-sm">
          <Checkbox
            className="mt-0.5"
            aria-label={formatMessage(copyPt.formatEndEnrollment, row.className)}
            checked={ids.includes(row.id)}
            onCheckedChange={(checked) =>
              state.change({
                enrollmentIds: checked ? [...ids, row.id] : ids.filter((id) => id !== row.id),
              })
            }
          />
          <span className="grid gap-0.5">
            {row.className}
            {ids.includes(row.id) && (
              <EnrollmentNotices row={row} effectiveDate={amounts.effectiveDate} />
            )}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** What ending this enrollment changes besides the end itself. */
function EnrollmentNotices({
  row,
  effectiveDate,
}: {
  row: TerminationPreview["enrollments"][number];
  effectiveDate: string;
}): ReactElement {
  return (
    <>
      {row.earliestExitDate > effectiveDate && (
        <Notice>
          {formatMessage(copyPt.terminationFormatExitKept, formatDateOnlyBR(row.earliestExitDate))}
        </Notice>
      )}
      {row.scheduledExitDate && (
        <Notice>
          {formatMessage(
            copyPt.terminationFormatExitReplaced,
            formatDateOnlyBR(row.scheduledExitDate),
          )}
        </Notice>
      )}
      {row.scheduledChanges && !row.scheduledExitDate && (
        <Notice>{copyPt.terminationMoveCancelled}</Notice>
      )}
      {row.semesterPublished && <Notice>{copyPt.terminationPlaceToReview}</Notice>}
    </>
  );
}

function Hint({ children }: { children: string }): ReactElement {
  return <span className="block text-caption text-muted-foreground">{children}</span>;
}

/** Said beside the choice that causes it; it never stops the reader. */
function Notice({ children }: { children: string }): ReactElement {
  return (
    <span className="flex items-start gap-1.5 text-caption">
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-warning" />
      {children}
    </span>
  );
}
