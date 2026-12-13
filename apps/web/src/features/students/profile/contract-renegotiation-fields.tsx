import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import {
  Checkbox,
  CurrencyInput,
  Field,
  FieldError,
  FormRow,
  FormSection,
  Label,
} from "@lazuli/ui";
import { NarrativeField } from "~/features/shared/task-form";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import type { RenegotiationOptions, RenegotiationPreview } from "./contract-renegotiation-dialog";

export function RenegotiationFields({
  options,
  ids,
  amount,
  reason,
  errors,
  onIds,
  onAmount,
  onReason,
}: {
  options: RenegotiationOptions;
  ids: string[];
  amount: number | null;
  reason: string;
  errors: Record<string, string>;
  onIds: (ids: string[]) => void;
  onAmount: (amount: number | null) => void;
  onReason: (reason: string) => void;
}): ReactElement {
  return (
    <div className="grid items-start gap-4 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.3fr)]">
      <FormSection title={copyPt.newConditions} className="md:border-r md:pr-4">
        <FormRow>
          <Field>
            <Label htmlFor="renegotiation-amount">{copyPt.newValuePerSelectedInstallment}</Label>
            <div className="max-w-48">
              <CurrencyInput
                id="renegotiation-amount"
                name="newAmountCents"
                autoComplete="off"
                placeholder={copyPt.r000}
                size="sm"
                value={amount}
                onValueChange={onAmount}
                invalid={Boolean(errors.newAmountCents)}
              />
            </div>
            <FieldError match={Boolean(errors.newAmountCents)}>
              {errors.newAmountCents ? copyPt.enterTheNewValueInReals : undefined}
            </FieldError>
          </Field>
        </FormRow>
        <RenegotiationReason reason={reason} error={errors.reason} onReason={onReason} />
      </FormSection>
      <RenegotiationInstallments options={options} ids={ids} errors={errors} onIds={onIds} />
    </div>
  );
}

function RenegotiationReason({
  reason,
  error,
  onReason,
}: {
  reason: string;
  error: string | undefined;
  onReason: (reason: string) => void;
}): ReactElement {
  return (
    <>
      <NarrativeField
        name="reason"
        label={copyPt.reasonAndNegotiatedConditions}
        value={reason}
        onChange={onReason}
        placeholder={copyPt.explainTheStatusAndTheAgreementWithTheGuardian}
        rows={2}
        error={error}
      />
      <p className="text-caption text-muted-foreground">
        {copyPt.theNewValueOnlySelectedInstallmentsAccumulateDiscountPunctuality}
      </p>
    </>
  );
}

export function RenegotiationReview({
  preview,
  reason,
}: {
  preview: RenegotiationPreview;
  reason: string;
}): ReactElement {
  const before = preview.lines.reduce((sum, line) => sum + line.balanceCents, 0);
  return (
    <div className="grid items-start gap-4 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.3fr)]">
      <section
        className="grid gap-3 md:border-r md:pr-4"
        aria-label={copyPt.summaryOfRenegotiation}
      >
        <h3 className="text-sm font-semibold">{copyPt.checkOutTheReduction}</h3>
        <dl className="grid gap-2 text-sm">
          <Amount label={copyPt.currentBalanceOfSelected} cents={before} />
          <Amount label={copyPt.reductionGranted} cents={preview.reductionCents} />
          <Amount
            label={copyPt.balanceAfterRenegotiation}
            cents={before - preview.reductionCents}
          />
        </dl>
        <p className="text-caption text-muted-foreground">
          {copyPt.theContractEnrollmentRemainActivePreviousPaymentsArePreserved}
        </p>
        <p className="whitespace-pre-wrap text-caption">
          <strong>{copyPt.reasonLabel}</strong> {reason}
        </p>
      </section>
      <RenegotiationReviewLines preview={preview} />
    </div>
  );
}

function RenegotiationInstallments({
  options,
  ids,
  errors,
  onIds,
}: {
  options: RenegotiationOptions;
  ids: string[];
  errors: Record<string, string>;
  onIds: (ids: string[]) => void;
}): ReactElement {
  return (
    <FormSection
      title={formatMessage(copyPt.formatContractInstallmentsSelected, ids.length)}
      description={copyPt.chooseWhichMonthlyFeesWillBeReduced}
    >
      <Field>
        <div
          className="scrollbar-subtle max-h-64 overflow-y-auto pr-4"
          tabIndex={0}
          role="group"
          aria-label={copyPt.installmentsToRenegotiate}
          aria-invalid={Boolean(errors.installmentIds)}
        >
          {options.lines.length === 0 && (
            <p className="py-3 text-sm text-muted-foreground">
              {copyPt.noSplitsWithMainOpenToReduce}
            </p>
          )}
          {options.lines.map((line) => (
            <RenegotiationInstallment
              key={line.id}
              line={line}
              today={options.today}
              checked={ids.includes(line.id)}
              onCheck={(checked) =>
                onIds(checked ? [...ids, line.id] : ids.filter((id) => id !== line.id))
              }
            />
          ))}
        </div>
        <FieldError match={Boolean(errors.installmentIds)}>{errors.installmentIds}</FieldError>
      </Field>
    </FormSection>
  );
}

function RenegotiationInstallment({
  line,
  today,
  checked,
  onCheck,
}: {
  line: RenegotiationOptions["lines"][number];
  today: string;
  checked: boolean;
  onCheck: (checked: boolean) => void;
}): ReactElement {
  return (
    <label className="flex items-start gap-2 border-b py-2 text-caption">
      <Checkbox
        aria-labelledby={`renegotiation-line-${line.id}`}
        checked={checked}
        onCheckedChange={onCheck}
      />
      <span id={`renegotiation-line-${line.id}`} className="grid min-w-0 flex-1 gap-0.5">
        <span className="flex flex-wrap justify-between gap-x-3 font-medium">
          <span>
            {copyPt.installment} {line.sequence} · {formatDateOnlyBR(line.dueDate)}
          </span>
          <span className="font-numeric tabular-nums">{money(line.principalCents)}</span>
        </span>
        <span className="text-muted-foreground">
          {line.dueDate < today ? copyPt.overdue : copyPt.upcoming}
          {line.paidCents > 0 &&
            formatMessage(
              copyPt.formatPaidMinimum,
              money(line.paidCents),
              money(line.minimumCents),
            )}
          {line.chargesCents > 0 && formatMessage(copyPt.formatCharges, money(line.chargesCents))}
        </span>
      </span>
    </label>
  );
}

function RenegotiationReviewLines({ preview }: { preview: RenegotiationPreview }): ReactElement {
  return (
    <section className="grid gap-2" aria-label={copyPt.selectedInstallments}>
      <h3 className="text-sm font-semibold">
        {copyPt.newValueLabel} {money(preview.newAmountCents)} {copyPt.perInstallment}
      </h3>
      <ul className="scrollbar-subtle max-h-64 overflow-y-auto pr-4 text-caption">
        {preview.lines.map((line) => (
          <li key={line.id} className="grid gap-0.5 border-b py-2">
            <span className="flex flex-wrap justify-between gap-x-3">
              <span>
                {copyPt.installment} {line.sequence} · {formatDateOnlyBR(line.dueDate)}
              </span>
              <span>
                {money(line.principalCents)} → {money(preview.newAmountCents)}
              </span>
            </span>
            <span className="text-muted-foreground">
              {copyPt.balanceReceivableLabel} {money(line.resultingBalanceCents)}
              {line.chargesCents > 0 &&
                formatMessage(copyPt.formatIncludesInCharges, money(line.chargesCents))}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Amount({ label, cents }: { label: string; cents: number }): ReactElement {
  return (
    <div className="flex flex-wrap justify-between gap-x-3">
      <dt>{label}</dt>
      <dd className="font-numeric font-semibold tabular-nums">{money(cents)}</dd>
    </div>
  );
}

export function RenegotiationHistory({
  history,
}: {
  history: RenegotiationOptions["history"];
}): ReactElement | null {
  if (history.length === 0) return null;
  return (
    <details className="border-t pt-3 text-caption">
      <summary className="cursor-pointer font-medium">
        {copyPt.previousRenegotiationsWithSeparator} {history.length}
      </summary>
      <ul className="grid gap-3 pt-3">
        {history.map((row) => (
          <li key={row.id} className="grid gap-1">
            <p>
              {formatDateOnlyBR(row.effectiveDate)} · {row.installmentCount} {copyPt.installmentSAt}{" "}
              {money(row.newAmountCents)} {copyPt.bulletReductionOf} {money(row.reductionCents)}
            </p>
            <p className="whitespace-pre-wrap text-muted-foreground">
              {row.reason} · {row.actorName}
            </p>
          </li>
        ))}
      </ul>
    </details>
  );
}
