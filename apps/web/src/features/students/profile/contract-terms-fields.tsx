"use client";
import type { ReactElement } from "react";
import { Field, FieldError, Input, Label } from "@lazuli/ui";
import { NarrativeField } from "~/features/shared/task-form";
import { UnitField } from "~/features/settings/settings-sections";
import copyPt from "../../../i18n/pt";
import {
  TERM_GROUPS,
  isMoneyTerm,
  termChanges,
  type ContractTerms,
  type TermErrors,
  type TermField,
  type TermForm,
} from "./contract-terms-model";
import styles from "./contract-terms.module.css";

export function TermsFields({
  form,
  errors,
  disabled,
  onChange,
}: {
  form: TermForm;
  errors: TermErrors;
  disabled: boolean;
  onChange: (name: keyof TermForm, value: string) => void;
}): ReactElement {
  return (
    <>
      {TERM_GROUPS.map((group) => (
        <fieldset key={group.label} className={styles.group} disabled={disabled}>
          <legend className={styles.legend}>{group.label}</legend>
          {group.fields.map((field) => (
            <TermInput
              key={field.name}
              field={field}
              value={form[field.name]}
              error={errors[field.name]}
              onChange={(value) => onChange(field.name, value)}
            />
          ))}
        </fieldset>
      ))}
      <NarrativeField
        name="scholarshipAgreement"
        label={copyPt.scholarshipAgreement}
        rows={2}
        value={form.scholarshipAgreement}
        onChange={(value) => onChange("scholarshipAgreement", value)}
        placeholder=""
        error={errors.scholarshipAgreement}
      />
    </>
  );
}

function TermInput({
  field,
  value,
  error,
  onChange,
}: {
  field: TermField;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}): ReactElement {
  const unit = isMoneyTerm(field.name) ? "R$" : "%";
  return (
    <Field name={field.name} render={<div className={styles.row} />}>
      <Label htmlFor={field.name}>
        {field.label} <span className="sr-only">({unit})</span>
      </Label>
      <UnitField unit={unit}>
        <Input
          id={field.name}
          name={field.name}
          autoComplete="off"
          inputMode="decimal"
          invalid={error !== undefined}
          size="compact-responsive"
          type="text"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </UnitField>
      <FieldError match={error !== undefined}>{error}</FieldError>
    </Field>
  );
}

/** Before and after of every term that changes; nothing when none does. */
export function TermsChanges({
  before,
  after,
}: {
  before: ContractTerms;
  after: ContractTerms;
}): ReactElement | null {
  const changes = termChanges(before, after);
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
