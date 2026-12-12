"use client";
import type { ReactElement } from "react";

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
  onChange,
}: {
  label: string;
  value: string;
  options: Record<string, string>;
  onChange: (value: string) => void;
}): ReactElement {
  return (
    <Field>
      <Label>{label}</Label>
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
    <FormSection title="Primeiro contato">
      <TextControl
        name="fullName"
        label="Nome completo"
        placeholder="Nome do lead"
        value={draft.fullName}
        onChange={(value) => change("fullName", value)}
        error={errors.fullName}
      />
      <FormRow columns={2}>
        <TextControl
          name="phone"
          label="Telefone"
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
          label="E-mail"
          placeholder="nome@exemplo.com"
          value={draft.email ?? ""}
          onChange={(value) => change("email", value)}
          error={errors.email}
        />
      </FormRow>
    </FormSection>
  );
}
