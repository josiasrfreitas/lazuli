"use client";
import { useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import {
  CurrencyInput,
  Input,
  SegmentedControl,
  SegmentedControlItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui";
import { yearOf } from "@lazuli/domain/student-ledger";
import { formatBRLFromCents, formatDateOnlyBR } from "~/lib/format";
import { maskDateBR } from "~/lib/masks";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { missingDay, plausible, readDate } from "./read-date";
import { useLedger, useStore } from "./store";
import { plural, shareText } from "./texts";
import styles from "./inputs.module.css";

export function Field({
  label,
  hint,
  children,
  wide = false,
}: {
  label: string;
  hint?: ReactNode;
  children: (id: string) => ReactNode;
  wide?: boolean;
}): ReactElement {
  const id = useId();
  return (
    <div className={styles.field} data-wide={wide || undefined}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      {children(id)}
      {hint ? <small className={styles.hint}>{hint}</small> : null}
    </div>
  );
}

type MoneyProps = {
  id?: string;
  value: number | null;
  onChange: (cents: number | null) => void;
  /** Shows, inside the field, which share of this amount the value is. */
  of?: number | null;
  label?: string;
  placeholder?: string;
  autoFocus?: boolean;
  disabled?: boolean;
};
/** Entering selects the amount, so typing replaces it. */
export function Money({ value, onChange, of, label, ...props }: MoneyProps): ReactElement {
  const entering = useRef(false);
  const [doubt, setDoubt] = useState<number | null>(null);
  const share = of === undefined ? null : shareText(value, of);
  return (
    <span className={styles.money}>
      <CurrencyInput
        {...props}
        aria-label={label}
        autoComplete="off"
        onClick={(event) => {
          if (!entering.current) return;
          entering.current = false;
          event.preventDefault();
          event.currentTarget.select();
        }}
        onFocus={(event) => {
          entering.current = true;
          event.preventDefault();
          event.currentTarget.select();
        }}
        onDoubt={setDoubt}
        onValueChange={onChange}
        size="sm"
        value={value}
      />
      {share ? <span className={styles.share}>{share}</span> : null}
      {doubt !== null && doubt === value ? (
        <small className={styles.hint} data-tone="warning" role="status">
          {formatMessage(copyPt.ledgerReadAs, formatBRLFromCents(doubt))}
        </small>
      ) : null}
    </span>
  );
}

const FULL = 10;
/** Typed date: "30/08" is enough. An odd year is accepted and pointed out, never refused. */
export function DateBox({
  id,
  value,
  onCommit,
  near,
  label,
  placeholder = copyPt.ddMmYyyyLabel,
  bare = false,
  disabled = false,
  past = false,
  onPending,
}: {
  id?: string;
  value: string;
  onCommit: (iso: string) => void;
  near?: string;
  label?: string;
  placeholder?: string;
  bare?: boolean;
  disabled?: boolean;
  /** The day of something that already happened. */
  past?: boolean;
  /** For a form with its own warnings: while this is not a date yet, it speaks of none. */
  onPending?: (pending: boolean) => void;
}): ReactElement {
  const { today } = useStore();
  const written = value ? formatDateOnlyBR(value) : "";
  const [text, setText] = useState(written);
  const [seen, setSeen] = useState(written);
  const [wrong, setWrong] = useState(false);
  const entering = useRef(false);
  if (seen !== written) {
    setSeen(written);
    // What could not be read stays there to be corrected, but it is no date for the form.
    if (!wrong || written) {
      setText(written);
      setWrong(false);
    }
  }
  const settle = (): void => {
    onPending?.(false);
    if (text === written) return;
    if (!text) {
      onCommit("");
      return;
    }
    const iso = past ? readDate(text, today, true) : readDate(text, near ?? (value || today));
    if (!iso) {
      setWrong(true);
      onCommit("");
      return;
    }
    setText(formatDateOnlyBR(iso));
    if (iso !== value) onCommit(iso);
  };
  // A form that follows what is being typed has its own words for the odd year.
  const odd = !onPending && text === written && value !== "" && !plausible(value, today);
  let hint: string | null = null;
  if (wrong) hint = missingDay(text, near ?? today) ?? copyPt.ledgerDateHelp;
  else if (odd) hint = formatMessage(copyPt.ledgerOddYear, yearOf(value));
  return (
    <span className={styles.date}>
      <Input
        aria-label={label}
        autoComplete="off"
        disabled={disabled}
        id={id}
        inputMode="numeric"
        invalid={wrong}
        onBlur={settle}
        onChange={(event) => {
          const next = maskDateBR(event.currentTarget.value);
          setText(next);
          setWrong(false);
          const iso = next.length === FULL ? readDate(next, value) : null;
          onPending?.(!iso && next !== written);
          if (iso && iso !== value) onCommit(iso);
        }}
        onClick={(event) => {
          if (entering.current) event.currentTarget.select();
          entering.current = false;
        }}
        onFocus={(event) => {
          entering.current = true;
          event.currentTarget.select();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && text !== written) {
            event.preventDefault();
            settle();
          }
        }}
        placeholder={placeholder}
        size="sm"
        title={hint ?? undefined}
        value={text}
      />
      {hint && !bare ? (
        <small className={styles.hint} data-tone="warning" role="status">
          {hint}
        </small>
      ) : null}
    </span>
  );
}

export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  wrap = false,
  hidden = false,
}: {
  label: string;
  value: T | null;
  options: readonly { id: T; label: string }[];
  onChange: (value: T) => void;
  wrap?: boolean;
  /** The label stays only for screen readers. */
  hidden?: boolean;
}): ReactElement {
  const id = useId();
  return (
    <div className={styles.field} data-wide data-wrap={wrap || undefined}>
      <span className={hidden ? "sr-only" : styles.label} id={id}>
        {label}
      </span>
      <SegmentedControl
        aria-labelledby={id}
        onValueChange={(next) => {
          const found = options.find((option) => option.id === next);
          if (found) onChange(found.id);
        }}
        size="sm"
        value={value}
        wrap={wrap}
      >
        {options.map((option) => (
          <SegmentedControlItem key={option.id} value={option.id}>
            {option.label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </div>
  );
}

export function Pick({
  id,
  value,
  options,
  onChange,
  label,
}: {
  id?: string;
  value: string;
  /** `short` is what the closed field shows, when the label is too long for it. */
  options: readonly { id: string; label: string; short?: string }[];
  onChange: (value: string) => void;
  label?: string;
}): ReactElement {
  return (
    <Select
      items={options.map(({ id: key, label: long, short }) => ({
        value: key,
        label: short ?? long,
      }))}
      onValueChange={(next) => onChange(next ?? "")}
      value={value}
    >
      <SelectTrigger aria-label={label} id={id} size="sm">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.id} value={option.id}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** A payment without a method must never look like one that has it. */
export function MethodPick({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string | null;
  onChange: (value: string | null) => void;
}): ReactElement {
  const { methods } = useLedger();
  return (
    <Pick
      id={id}
      onChange={(next) => onChange(next === "" ? null : next)}
      options={[
        { id: "", label: copyPt.ledgerMethodUnknown },
        ...methods.map(({ code, name }) => ({ id: code, label: name })),
      ]}
      value={value ?? ""}
    />
  );
}

/** Goes back or forward one month at a time. */
export function MonthStep({
  value,
  onChange,
  label,
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
}): ReactElement {
  const size = plural(Math.abs(value), [copyPt.ledgerMonthOne, copyPt.blocksMonths]);
  let words = copyPt.ledgerNoShift;
  if (value !== 0)
    words = formatMessage(value > 0 ? copyPt.ledgerForward : copyPt.ledgerBackward, size);
  return (
    <div aria-label={label} className={styles.step} role="group">
      <button
        aria-label={copyPt.ledgerMonthBefore}
        onClick={() => onChange(value - 1)}
        type="button"
      >
        −
      </button>
      <output>{words}</output>
      <button
        aria-label={copyPt.ledgerMonthAfter}
        onClick={() => onChange(value + 1)}
        type="button"
      >
        +
      </button>
    </div>
  );
}
