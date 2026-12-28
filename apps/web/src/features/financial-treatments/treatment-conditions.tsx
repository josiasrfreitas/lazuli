"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { CalendarClock, FileText, type LucideIcon } from "lucide-react";
import { cn, Field, FieldError, FormSection, Input, Label, Switch, Textarea } from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import { maskDateBR } from "~/lib/masks";
import { Reveal, Value } from "~/features/installments/payment/payment-parts";
import shared from "~/features/installments/payment/payment.module.css";
import { MIN_REASON_LENGTH, type TreatmentMode } from "./treatment-request";
import type { TreatmentState } from "./use-treatment";
import styles from "./treatment.module.css";

type StateProps = { state: TreatmentState };

export function SectionTitle({
  icon: Icon,
  children,
}: {
  icon: LucideIcon;
  children: string;
}): ReactElement {
  return (
    <span className="flex items-center gap-2">
      <Icon className="size-4" aria-hidden /> {children}
    </span>
  );
}

type Option = { mode: TreatmentMode; title: string; note: string; result: number | null };
/** Explicit answers, each with what the family ends up owing beside it. */
export function ChargesChoice({ state }: StateProps): ReactElement {
  const before = state.balance;
  const reducing = state.mode === "reduce";
  const { charges, lateFee } = state;
  const all = charges + lateFee;
  const someForgiven = (): Option[] => [
    {
      mode: "reduce",
      title: copyPt.treatmentReduce,
      note:
        reducing && state.reduction > 0
          ? formatMessage(copyPt.formatTreatmentForgives, money(state.reduction))
          : copyPt.treatmentReduceNote,
      result: reducing ? before - state.reduction : null,
    },
    {
      mode: "forgive",
      title: formatMessage(copyPt.formatTreatmentForgive, money(charges)),
      note: lateFee > 0 ? formatMessage(copyPt.formatTreatmentKeepsFee, money(lateFee)) : "",
      result: before - charges,
    },
  ];
  const options: Option[] = [
    { mode: "keep", title: copyPt.treatmentKeep, note: copyPt.treatmentKeepNote, result: before },
    ...(charges > 0 ? someForgiven() : []),
    ...(lateFee > 0
      ? [
          {
            mode: "clear" as const,
            title: formatMessage(copyPt.formatTreatmentForgive, money(all)),
            note: charges > 0 ? copyPt.treatmentClearsFeeToo : copyPt.treatmentClearsFee,
            result: before - all,
          },
        ]
      : []),
  ];
  return (
    <fieldset className={cn(styles.choice, shared.enter)}>
      <legend>
        {copyPt.treatmentUnpaidCharges} <Value>{money(all)}</Value>
      </legend>
      <div className={styles.options}>
        {options.map((option) => (
          <label key={option.mode} data-checked={state.mode === option.mode || undefined}>
            <input
              type="radio"
              name="charges-mode"
              value={option.mode}
              checked={state.mode === option.mode}
              onChange={() => state.changeMode(option.mode)}
            />
            <span className={styles.dot} aria-hidden />
            <span className={styles.optionText}>
              <span>{option.title}</span>
              <span className={shared.meta}>{option.note}</span>
            </span>
            {option.result !== null && (
              <span className={styles.optionResult}>
                <span className={shared.meta}>{copyPt.treatmentBecomes}</span>{" "}
                <Value>{money(option.result)}</Value>
              </span>
            )}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function NewDueDate({ state }: StateProps): ReactElement {
  return (
    <FormSection
      title={<SectionTitle icon={CalendarClock}>{copyPt.newDueDate}</SectionTitle>}
      description={
        state.suspension ? copyPt.noNewInterestUntilThatDate : copyPt.keepsTheCurrentDueDates
      }
      action={
        !state.suspensionOnly && (
          <Switch
            name="suspend"
            aria-label={copyPt.treatmentGiveNewDate}
            checked={state.suspension}
            onCheckedChange={state.changeSuspension}
          />
        )
      }
    >
      <Reveal open={state.suspension}>
        <div className={shared.dateField}>
          <Field>
            <Label htmlFor="treatment-until">{copyPt.treatmentPayUntil}</Label>
            <Input
              id="treatment-until"
              name="until"
              autoComplete="off"
              placeholder={copyPt.ddMmYyyyLabel}
              inputMode="numeric"
              size="sm"
              className="font-numeric"
              value={state.until}
              invalid={Boolean(state.errors.until)}
              onChange={(event) => state.changeUntil(maskDateBR(event.target.value))}
            />
            {state.errors.until && <FieldError match>{state.errors.until}</FieldError>}
          </Field>
        </div>
      </Reveal>
    </FormSection>
  );
}

export function Reason({ state }: StateProps): ReactElement {
  const written = state.reason.trim().length >= MIN_REASON_LENGTH;
  const missing = state.acts && !written && !state.errors.reason && !state.uncertain;
  return (
    <FormSection
      title={<SectionTitle icon={FileText}>{copyPt.reasonForTheAgreement}</SectionTitle>}
    >
      <Field>
        <Label htmlFor="treatment-reason" className="sr-only">
          {copyPt.reasonForTheAgreement}
        </Label>
        <Textarea
          id="treatment-reason"
          name="reason"
          autoComplete="off"
          rows={3}
          maxLength={2000}
          placeholder={copyPt.eGResponsibleRequestedDeadlineUntilNextReceipt}
          value={state.reason}
          invalid={Boolean(state.errors.reason)}
          onChange={(event) => state.changeReason(event.target.value)}
        />
        {state.errors.reason && <FieldError match>{state.errors.reason}</FieldError>}
        {missing && (
          <p className="text-caption text-warning" role="status">
            {copyPt.treatmentReasonMissing}
          </p>
        )}
      </Field>
    </FormSection>
  );
}
