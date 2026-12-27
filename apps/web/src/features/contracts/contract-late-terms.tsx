"use client";
import type { ReactElement } from "react";
import { CurrencyInput, Field, FieldError, FormSection, Label } from "@lazuli/ui";
import copyPt from "../../i18n/pt";
import { formatMessage } from "../../i18n/format-message";
import type { FormProps } from "./contract-form-fields";
import styles from "./contract-setup.module.css";

const CENTS_PER_REAL = 100;
const PERCENT = 100;
const PERCENT_DECIMALS = 4;

type Props = Pick<FormProps, "fields" | "errors" | "change">;
type RateField = "punctualityDiscountPct" | "interestRatePct";

const decimal = (value: string | undefined): number => Number((value ?? "").replace(",", "."));

function centsOf(value: string | undefined): number | null {
  const cents = Math.round(decimal(value) * CENTS_PER_REAL);
  return value?.trim() && Number.isSafeInteger(cents) ? cents : null;
}

/** What a percentage of the tuition comes to, and back. The contract keeps the percentage. */
export function rateCents(rate: string | undefined, tuitionCents: number | null): number | null {
  if (!rate?.trim() || !tuitionCents) return null;
  const cents = Math.round((tuitionCents * decimal(rate)) / PERCENT);
  return Number.isSafeInteger(cents) ? cents : null;
}

export function rateFromCents(cents: number | null, tuitionCents: number | null): string {
  if (cents === null || !tuitionCents) return "";
  const rate = Number(((cents / tuitionCents) * PERCENT).toFixed(PERCENT_DECIMALS));
  return String(rate).replace(".", ",");
}

/** Typed in reais, as the family hears it; the percentage it means stays beside it. */
function RateInReais({
  name,
  label,
  note,
  fields,
  errors,
  change,
}: Props & { name: RateField; label: string; note: string }): ReactElement {
  const tuition = centsOf(fields.monthlyAmount);
  const error = errors[name];
  return (
    <Field name={name}>
      <Label>{label}</Label>
      <CurrencyInput
        name={name}
        size="sm"
        autoComplete="off"
        disabled={!tuition}
        invalid={Boolean(error)}
        value={rateCents(fields[name], tuition)}
        onValueChange={(cents) => change(name, rateFromCents(cents, tuition) || "0")}
      />
      {error ? (
        <FieldError match>{error}</FieldError>
      ) : (
        <small className={styles.help}>{formatMessage(note, fields[name] || "0")}</small>
      )}
    </Field>
  );
}

export function PunctualityInReais(props: Props): ReactElement | null {
  if (props.fields.scholarshipMode !== "NONE") return null;
  return (
    <RateInReais
      {...props}
      name="punctualityDiscountPct"
      label={copyPt.contractOnTimeDiscount}
      note={copyPt.formatContractRateOfTuition}
    />
  );
}

/** What late payment costs in this contract, written out so it can be agreed on. */
export function LateTerms(props: Props): ReactElement {
  const { fields, errors, change } = props;
  return (
    <FormSection title={copyPt.contractIfLate}>
      <div className={styles.dates}>
        <Field name="fixedLateFee">
          <Label>{copyPt.contractTermsLateFee}</Label>
          <CurrencyInput
            name="fixedLateFee"
            size="sm"
            autoComplete="off"
            invalid={Boolean(errors.fixedLateFee)}
            value={centsOf(fields.fixedLateFee)}
            onValueChange={(cents) =>
              change("fixedLateFee", ((cents ?? 0) / CENTS_PER_REAL).toFixed(2))
            }
          />
          {errors.fixedLateFee ? (
            <FieldError match>{errors.fixedLateFee}</FieldError>
          ) : (
            <small className={styles.help}>{copyPt.contractLateFeeNote}</small>
          )}
        </Field>
        <RateInReais
          {...props}
          name="interestRatePct"
          label={copyPt.interestPerMonth}
          note={copyPt.formatContractRatePerMonth}
        />
      </div>
    </FormSection>
  );
}
