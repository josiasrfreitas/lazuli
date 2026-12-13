"use client";
import copyPt from "../../i18n/pt";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import {
  Field,
  FieldError,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui";

function ControlLabel({ label, icon }: { label: string; icon?: ReactNode }): ReactNode {
  if (!icon) return label;
  return (
    <span className="inline-flex items-center gap-1.5">
      {icon}
      {label}
    </span>
  );
}

export function SelectControl({
  name,
  label,
  value,
  onChange,
  choices,
  error,
  hideLabel = false,
  labelIcon,
}: {
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  choices: { value: string; label: string }[];
  error?: string | undefined;
  hideLabel?: boolean;
  labelIcon?: ReactNode;
}): ReactElement {
  return (
    <Field name={name} className={hideLabel ? "self-end" : undefined}>
      <Label htmlFor={name} className={hideLabel ? "sr-only" : undefined}>
        <ControlLabel label={label} icon={labelIcon} />
      </Label>
      <Select
        name={name}
        items={choices}
        value={value || null}
        onValueChange={(selected) => onChange(selected ?? "")}
      >
        <SelectTrigger id={name} size="sm" invalid={Boolean(error)}>
          <SelectValue placeholder={copyPt.select} />
        </SelectTrigger>
        <SelectContent>
          {choices.map((choice) => (
            <SelectItem key={choice.value} value={choice.value}>
              {choice.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldError match={Boolean(error)}>{error}</FieldError>
    </Field>
  );
}

export function TextControl({
  name,
  label,
  placeholder,
  value,
  onChange,
  error,
  inputMode,
  type,
  invalid,
  labelIcon,
}: {
  name: string;
  label: string;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  inputMode?: ComponentProps<"input">["inputMode"];
  type?: ComponentProps<"input">["type"];
  invalid?: boolean | undefined;
  labelIcon?: ReactNode;
}): ReactElement {
  return (
    <Field>
      <Label htmlFor={name}>
        <ControlLabel label={label} icon={labelIcon} />
      </Label>
      <Input
        id={name}
        type={type}
        name={name}
        autoComplete="off"
        placeholder={placeholder}
        size="sm"
        inputMode={inputMode}
        invalid={invalid ?? Boolean(error)}
        aria-describedby={error ? `${name}-error` : undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <FieldError id={`${name}-error`} match={Boolean(error)}>
        {error}
      </FieldError>
    </Field>
  );
}
