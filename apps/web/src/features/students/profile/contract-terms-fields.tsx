"use client";
import type { ReactElement } from "react";
import {
  Alert,
  Field,
  FieldError,
  Input,
  Label,
  SegmentedControl,
  SegmentedControlItem,
} from "@lazuli/ui";
import { NarrativeField } from "~/features/shared/task-form";
import { UnitField } from "~/features/settings/settings-sections";
import { formatBRLFromCents as brl } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import {
  CLEARABLE,
  isMoneyTerm,
  onTimeChange,
  shareBase,
  shareCents,
  shareText,
  isOfInstallment,
  termGroups,
  termChanges,
  termValue,
  withShare,
  withTerm,
  type ContractTerms,
  type TermErrors,
  type TermField,
  type TermForm,
  type TermsScope,
} from "./contract-terms-model";
import { MoneyField } from "./money-field";
import styles from "./contract-terms.module.css";

export function TermsFields({
  form,
  fixedDiscountCents,
  byTotal = false,
  errors,
  disabled,
  onChange,
}: {
  form: TermForm;
  fixedDiscountCents: number | null;
  byTotal?: boolean;
  errors: TermErrors;
  disabled: boolean;
  onChange: (form: TermForm) => void;
}): ReactElement {
  const charged = termValue(form, "monthlyAmountCents");
  return (
    <>
      {termGroups(byTotal).map((group) => (
        <fieldset key={group.label} className={styles.group} disabled={disabled}>
          <legend className={styles.legend}>{group.label}</legend>
          {group.fields.map((field) => (
            <TermInput
              key={field.name}
              field={field}
              form={form}
              fixedDiscountCents={fixedDiscountCents}
              byTotal={byTotal}
              error={errors[field.name]}
              onChange={onChange}
            />
          ))}
          {group.fields.some((field) => field.name === "scholarshipPct") && charged !== null && (
            <p className={styles.result} role="status">
              {formatMessage(copyPt.formatContractTermsCharged, brl(charged))}
            </p>
          )}
          {group.hint && <p className={styles.hint}>{group.hint}</p>}
        </fieldset>
      ))}
      {!byTotal && (
        <NarrativeField
          name="scholarshipAgreement"
          label={copyPt.scholarshipAgreement}
          rows={2}
          value={form.scholarshipAgreement}
          onChange={(value) => onChange({ ...form, scholarshipAgreement: value })}
          placeholder=""
          error={errors.scholarshipAgreement}
        />
      )}
    </>
  );
}

/** The percentage of the amount typed, or that it is for each installment of a total. */
const besideShare = (
  form: TermForm,
  { name, byTotal }: { name: TermField["name"]; byTotal: boolean },
): string => (byTotal && isOfInstallment(name) ? copyPt.contractTermsEach : shareText(form, name));

/** Amounts are typed in reais and read as a percentage beside them, never the other way around. */
function TermInput({
  field: { name, label },
  form,
  fixedDiscountCents,
  byTotal,
  error,
  onChange,
}: {
  field: TermField;
  form: TermForm;
  fixedDiscountCents: number | null;
  byTotal: boolean;
  error: string | undefined;
  onChange: (form: TermForm) => void;
}): ReactElement {
  const base = shareBase(form, { name, fixedDiscountCents });
  const money = isMoneyTerm(name);
  const tooHigh = error && base !== null && form[name] !== "";
  return (
    <Field name={name} render={<div className={styles.row} />}>
      <Label htmlFor={name}>{label}</Label>
      {money || base !== null ? (
        <MoneyField
          id={name}
          name={name}
          size="sm"
          autoComplete="off"
          invalid={error !== undefined}
          placeholder={CLEARABLE.has(name) ? copyPt.contractTermsNone : undefined}
          value={money ? termValue(form, name) : shareCents(form, { name, fixedDiscountCents })}
          onValueChange={(cents) =>
            onChange(
              money
                ? withTerm(form, { name, value: cents })
                : withShare(form, { name, cents, fixedDiscountCents }),
            )
          }
        />
      ) : (
        <UnitField unit="%">
          <Input
            id={name}
            name={name}
            autoComplete="off"
            inputMode="decimal"
            invalid={error !== undefined}
            size="sm"
            type="text"
            value={form[name]}
            onChange={(event) => onChange({ ...form, [name]: event.target.value })}
          />
        </UnitField>
      )}
      <span className={styles.beside}>
        {base !== null && besideShare(form, { name, byTotal })}
        {name === "cancellationFeePct" && copyPt.contractTermsOfWhatIsLeft}
      </span>
      <FieldError match={error !== undefined}>
        {tooHigh ? formatMessage(copyPt.formatContractTermsTooHigh, brl(base)) : error}
      </FieldError>
    </Field>
  );
}

/** Before and after of every term that changes; nothing when none does. */
export function TermsChanges({
  before,
  after,
  totalLess,
}: {
  before: ContractTerms;
  after: ContractTerms;
  totalLess?: number | undefined;
}): ReactElement | null {
  const changes = termChanges({ before, after, totalLess });
  if (changes.length === 0) return null;
  return (
    <table className={styles.changes} aria-label={copyPt.contractTermsChangesLabel}>
      <thead>
        <tr>
          <th scope="col">{copyPt.contractTermsChangesLabel}</th>
          <th scope="col">{copyPt.contractTermsBefore}</th>
          <th scope="col">{copyPt.contractTermsAfter}</th>
        </tr>
      </thead>
      <tbody>
        {changes.map((change) => (
          <tr key={change.name}>
            <th scope="row">{change.label}</th>
            <td>{change.before}</td>
            <td>{change.after}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A scholarship takes the discount for paying on time away, which can cost more than it gives. */
export function OnTimeWarning({
  terms,
  fixedDiscountCents,
}: {
  terms: { before: ContractTerms; after: ContractTerms };
  fixedDiscountCents: number;
}): ReactElement | null {
  const prices = onTimeChange(terms, fixedDiscountCents);
  if (!prices) return null;
  return (
    <Alert role="note" variant="warning">
      {formatMessage(copyPt.contractTermsOnTimeChange, brl(prices.before), brl(prices.after))}
    </Alert>
  );
}

/** Whether overdue installments keep the terms they had. */
export function TermsScopeField({
  scope,
  disabled,
  onScope,
}: {
  scope: TermsScope;
  disabled: boolean;
  onScope: (scope: TermsScope) => void;
}): ReactElement {
  return (
    <div className="grid gap-2">
      <span className={styles.legend}>{copyPt.contractTermsReach}</span>
      <SegmentedControl
        aria-label={copyPt.contractTermsReach}
        value={scope}
        disabled={disabled}
        onValueChange={(value) => {
          if (value === "ALL" || value === "UPCOMING") onScope(value);
        }}
      >
        <SegmentedControlItem value="UPCOMING">{copyPt.contractTermsUpcoming}</SegmentedControlItem>
        <SegmentedControlItem value="ALL">{copyPt.contractTermsAll}</SegmentedControlItem>
      </SegmentedControl>
      <p className="text-sm text-muted-foreground">
        {scope === "ALL" ? copyPt.contractTermsAllHint : copyPt.contractTermsUpcomingHint}
      </p>
    </div>
  );
}
