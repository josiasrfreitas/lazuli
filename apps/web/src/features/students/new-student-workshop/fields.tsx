"use client";

import { CurrencyInput } from "@lazuli/ui/components/currency-input";
import { Field, FieldError } from "@lazuli/ui/components/field";
import { Input } from "@lazuli/ui/components/input";
import { Label } from "@lazuli/ui/components/label";
import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui/components/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui/components/select";
import type { ReactElement, ReactNode } from "react";

import { maskDateBR } from "~/lib/masks";

import styles from "./form.module.css";
import motion from "./motion.module.css";

type Span = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 9 | 12;
const SPAN: Record<Span, string | undefined> = {
  1: styles.s1,
  2: styles.s2,
  3: styles.s3,
  4: styles.s4,
  5: styles.s5,
  6: styles.s6,
  7: styles.s7,
  9: styles.s9,
  12: styles.s12,
};

type FieldFrame = {
  label: string;
  name: string;
  span?: Span;
  error?: string | undefined;
};

function Frame({
  label,
  name,
  span = 3,
  error,
  children,
}: FieldFrame & { children: ReactNode }): ReactElement {
  return (
    <Field className={SPAN[span]} name={name}>
      <Label>{label}</Label>
      {children}
      {error ? (
        <FieldError className={motion.enter} match>
          {error}
        </FieldError>
      ) : null}
    </Field>
  );
}

export function TextField({
  value,
  onChange,
  placeholder,
  mask,
  inputMode,
  suffix,
  disabled,
  ...frame
}: FieldFrame & {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  mask?: (raw: string) => string;
  inputMode?: "numeric" | "tel" | "email";
  suffix?: string;
  disabled?: boolean;
}): ReactElement {
  const input = (
    <Input
      autoComplete="off"
      disabled={disabled}
      inputMode={inputMode}
      invalid={Boolean(frame.error)}
      name={frame.name}
      onChange={(event) => onChange(mask ? mask(event.target.value) : event.target.value)}
      placeholder={placeholder}
      value={value}
    />
  );
  return (
    <Frame {...frame}>
      {suffix ? (
        <div className={styles.suffix}>
          {input}
          <span aria-hidden="true">{suffix}</span>
        </div>
      ) : (
        input
      )}
    </Frame>
  );
}

export function DateField(
  props: FieldFrame & { value: string; onChange: (value: string) => void },
): ReactElement {
  return <TextField {...props} inputMode="numeric" mask={maskDateBR} placeholder="dd/mm/aaaa" />;
}

export function MoneyField({
  value,
  onChange,
  ...frame
}: FieldFrame & {
  value: number | null;
  onChange: (cents: number | null) => void;
}): ReactElement {
  return (
    <Frame {...frame}>
      <CurrencyInput
        autoComplete="off"
        invalid={Boolean(frame.error)}
        name={frame.name}
        onValueChange={onChange}
        placeholder="R$ 0,00"
        value={value}
      />
    </Frame>
  );
}

type Options<T extends string> = readonly { id: T; label: string }[];

export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  fill = false,
  size = "md",
}: {
  label: string;
  value: T;
  options: Options<T>;
  onChange: (value: T) => void;
  fill?: boolean;
  size?: "sm" | "md";
}): ReactElement {
  return (
    <SegmentedControl
      aria-label={label}
      className={fill ? styles.fill : undefined}
      onValueChange={(next) => {
        if (next) onChange(next as T);
      }}
      size={size}
      value={value}
    >
      {options.map((option) => (
        <SegmentedControlItem key={option.id} value={option.id}>
          {option.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

export function ChoiceField<T extends string>({
  span,
  fill,
  ...choice
}: Parameters<typeof Choice<T>>[0] & { span?: Span }): ReactElement {
  return (
    <div className={`grid gap-1.5 ${span ? (SPAN[span] ?? "") : ""}`}>
      <span aria-hidden="true" className="w-fit text-caption font-medium leading-4 text-foreground">
        {choice.label}
      </span>
      <Choice {...choice} fill={fill ?? Boolean(span)} />
    </div>
  );
}

export function Pick<T extends string>({
  label,
  value,
  options,
  onChange,
  placeholder,
  size = "md",
  invalid = false,
}: {
  label: string;
  value: T | null;
  options: Options<T>;
  onChange: (value: T) => void;
  placeholder?: string;
  size?: "sm" | "md";
  invalid?: boolean;
}): ReactElement {
  return (
    <Select<T>
      items={options.map((option) => ({ label: option.label, value: option.id }))}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
      value={value}
    >
      <SelectTrigger aria-invalid={invalid || undefined} aria-label={label} size={size}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.id} label={option.label} value={option.id}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** A group of the form: its name, an optional control at the end of the line, and the rows. */
export function Section({
  title,
  note,
  action,
  children,
}: {
  title: string;
  note?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}): ReactElement {
  return (
    <fieldset aria-label={title} className={styles.section}>
      <div className={styles.head}>
        <p className={styles.title}>
          {title}
          {note}
        </p>
        {action}
      </div>
      {children}
    </fieldset>
  );
}

export function Row({ children }: { children: ReactNode }): ReactElement {
  return <div className={styles.row}>{children}</div>;
}

/** A number or name that settles in place when it changes. */
export function Value({ children }: { children: string }): ReactElement {
  return (
    <span className={motion.value} key={children}>
      {children}
    </span>
  );
}
