"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement, ReactNode } from "react";

import {
  Field,
  FormRow,
  FormSection,
  Label,
  SegmentedControl,
  SegmentedControlItem,
} from "@lazuli/ui";
import { maskPhoneBR } from "~/lib/masks";
import { TextControl } from "~/features/classes/form-controls";

import type { CandidateFieldsProps } from "./candidate-model";

export function InterestChoice({
  label,
  value,
  options,
  hint,
  onChange,
}: {
  label: string;
  value: string;
  options: Record<string, string>;
  /** A `Hint` shown beside the label when the answer changes what happens next. */
  hint?: ReactNode;
  onChange: (value: string) => void;
}): ReactElement {
  return (
    <Field>
      {hint ? (
        <div className="flex items-center gap-1">
          <Label>{label}</Label>
          {hint}
        </div>
      ) : (
        <Label>{label}</Label>
      )}
      <SegmentedControl
        size="sm"
        aria-label={label}
        value={value}
        onValueChange={(next) => {
          if (next) onChange(next);
        }}
      >
        {Object.entries(options).map(([key, text]) => (
          <SegmentedControlItem key={key} value={key}>
            {text}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </Field>
  );
}
export function CandidateIdentityFields({
  draft,
  change,
  errors,
}: CandidateFieldsProps): ReactElement {
  return (
    <FormSection title={copyPt.firstContact}>
      <TextControl
        name="fullName"
        label={copyPt.fullName}
        placeholder={copyPt.leadName}
        value={draft.fullName}
        onChange={(value) => change("fullName", value)}
        error={errors.fullName}
      />
      <FormRow columns={2}>
        <TextControl
          name="phone"
          label={copyPt.phone}
          placeholder="(11) 99999-9999"
          inputMode="tel"
          value={draft.phone ?? ""}
          onChange={(value) =>
            change(
              "phone",
              value.trimStart().startsWith("+") ? value.trimStart() : maskPhoneBR(value),
            )
          }
          error={errors.phone}
        />
        <TextControl
          name="email"
          label={copyPt.email}
          placeholder={copyPt.nameExampleCom}
          value={draft.email ?? ""}
          onChange={(value) => change("email", value)}
          error={errors.email}
        />
      </FormRow>
    </FormSection>
  );
}
