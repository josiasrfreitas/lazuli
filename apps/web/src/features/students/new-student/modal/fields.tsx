"use client";

import {
  CurrencyInput,
  Field,
  FieldError,
  Input,
  Label,
  SegmentedControl,
  SegmentedControlItem,
  SelectionValue,
} from "@lazuli/ui";
import { ChevronDown } from "lucide-react";
import { useId, type ReactElement, type ReactNode } from "react";

import copyPt from "../../../../i18n/pt";
import { maskDateBR } from "~/lib/masks";

import styles from "./form.module.css";
import motion from "~/features/shared/form-motion.module.css";
import scale from "./scale.module.css";

/** How many of the twelve tracks a field takes; `s12` takes the whole line. */
type Span = "s1" | "s2" | "s3" | "s4" | "s6" | "s9" | "s12";

/** What is wrong with a field, rising into place under it. */
export function ErrorText({ children }: { children: string }): ReactElement {
  return (
    <div className={motion.enter}>
      <FieldError match>{children}</FieldError>
    </div>
  );
}

type FieldFrame = {
  label: string;
  name: string;
  span?: Span;
  error?: string | undefined;
};

function Frame({
  label,
  name,
  span = "s3",
  error,
  children,
}: FieldFrame & { children: ReactNode }): ReactElement {
  return (
    <div className={styles[span]}>
      <Field name={name}>
        <Label>{label}</Label>
        {children}
        {error ? <ErrorText>{error}</ErrorText> : null}
      </Field>
    </div>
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
  locked = false,
  onBlur,
  maxLength,
  required = false,
  ...frame
}: FieldFrame & {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  mask?: (raw: string) => string;
  inputMode?: "numeric" | "decimal" | "tel" | "email";
  suffix?: string;
  disabled?: boolean;
  /** The value came from the linked lead: it reads as a choice, not as text to type. */
  locked?: boolean;
  onBlur?: () => void;
  maxLength?: number;
  required?: boolean;
}): ReactElement {
  const input =
    locked && value ? (
      <SelectionValue value={value} />
    ) : (
      <Input
        aria-required={required || undefined}
        autoComplete="off"
        disabled={disabled}
        inputMode={inputMode}
        invalid={Boolean(frame.error)}
        maxLength={maxLength}
        name={frame.name}
        onBlur={onBlur}
        onChange={(event) => onChange(mask ? mask(event.target.value) : event.target.value)}
        placeholder={placeholder}
        // A value read from the registration arrives without punctuation.
        value={mask ? mask(value) : value}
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
  return (
    <TextField
      {...props}
      inputMode="numeric"
      mask={maskDateBR}
      placeholder={copyPt.ddMmYyyyLabel}
    />
  );
}

export function MoneyField({
  value,
  onChange,
  onBlur,
  ...frame
}: FieldFrame & {
  value: number | null;
  onChange: (cents: number | null) => void;
  onBlur?: () => void;
}): ReactElement {
  return (
    <Frame {...frame}>
      <CurrencyInput
        autoComplete="off"
        invalid={Boolean(frame.error)}
        name={frame.name}
        onBlur={onBlur}
        onValueChange={onChange}
        placeholder={copyPt.r000}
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
      className={fill ? "w-full" : undefined}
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
    <div className={`${styles.labelled} ${span ? (styles[span] ?? "") : ""}`}>
      <span aria-hidden="true" className={scale.label}>
        {choice.label}
      </span>
      <Choice {...choice} fill={fill ?? Boolean(span)} />
    </div>
  );
}

/** Folding a group into one line: what it says closed, and who decides. */
export type Fold = { open: boolean; summary: string; onToggle: () => void };

/** A group of the form: its name, an optional control at the end of the line, and the rows. */
export function Section({
  title,
  note,
  action,
  fold,
  children,
}: {
  title: string;
  note?: ReactNode;
  action?: ReactNode;
  fold?: Fold | undefined;
  children: ReactNode;
}): ReactElement {
  const body = useId();
  if (!fold)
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
  const { open, summary, onToggle } = fold;
  return (
    <fieldset aria-label={title} className={styles.section} data-fold={open ? "open" : "closed"}>
      <div className={styles.head}>
        <button
          aria-controls={body}
          aria-expanded={open}
          className={styles.toggle}
          onClick={onToggle}
          type="button"
        >
          <span className={styles.title}>{title}</span>
          <span className={`${styles.gist} ${motion.value}`} key={String(open)}>
            {open ? note : summary}
          </span>
          <ChevronDown aria-hidden="true" className="size-4" />
        </button>
        {open ? <div className={motion.enter}>{action}</div> : null}
      </div>
      <div className={motion.expand} data-open={open} id={body}>
        <div>
          <div className={styles.body}>{children}</div>
        </div>
      </div>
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
