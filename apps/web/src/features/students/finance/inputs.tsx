"use client";
import { useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import {
  CurrencyInput,
  Input,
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
import { useRefusedSign } from "./refused-sign";
import { useLedger, useStore } from "./store";
import { plural, shareText } from "./texts";
import styles from "./inputs.module.css";

export { Choice } from "./choice";

export function Field({
  label,
  hint,
  wrong = false,
  children,
  wide = false,
  id: known,
}: {
  label: string;
  /** When something else looks for the field. */
  id?: string;
  hint?: ReactNode;
  /** The hint says why what is written cannot be saved. */
  wrong?: boolean;
  children: (id: string) => ReactNode;
  wide?: boolean;
}): ReactElement {
  const own = useId();
  const id = known ?? own;
  return (
    <div className={styles.field} data-wide={wide || undefined}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      {children(id)}
      {hint ? (
        <small
          className={styles.hint}
          data-tone={wrong ? "wrong" : undefined}
          role={wrong ? "alert" : undefined}
        >
          {hint}
        </small>
      ) : null}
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
  invalid?: boolean;
};
/** Longer than this, the amount and its share would run over each other. */
const ROOM = 15;
function shareBeside(value: number | null, of: number | null | undefined): string | null {
  const share = of === undefined ? null : shareText(value, of);
  return share && formatBRLFromCents(value ?? 0).length + share.length <= ROOM ? share : null;
}
function Refusal(): ReactElement {
  return (
    <small className={styles.hint} data-tone="warning" role="alert">
      {copyPt.ledgerNoNegative}
    </small>
  );
}
function Doubt({ cents }: { cents: number }): ReactElement {
  return (
    <small className={styles.hint} data-tone="warning" role="status">
      {formatMessage(copyPt.ledgerReadAs, formatBRLFromCents(cents))}
    </small>
  );
}
/**
 * Entering selects the amount, so typing replaces it. A negative amount is never read as if it had
 * no sign: it stays written as it is, and nothing is saved, until somebody erases or replaces it.
 */
export function Money({ value, onChange, of, label, ...props }: MoneyProps): ReactElement {
  const entering = useRef(false);
  const [doubt, setDoubt] = useState<number | null>(null);
  const { refused, enter, ...capture } = useRefusedSign({
    value,
    onChange,
    disabled: props.disabled,
  });
  const invalid = props.invalid || refused !== null;
  const share = invalid ? null : shareBeside(value, of);
  return (
    <span className={styles.money} {...capture}>
      <CurrencyInput
        {...props}
        invalid={invalid}
        aria-label={label}
        autoComplete="off"
        // The button of the form reads it: see `dateWaits`.
        data-unsettled={refused !== null || undefined}
        onClick={(event) => {
          if (!entering.current) return;
          entering.current = false;
          event.preventDefault();
          event.currentTarget.select();
        }}
        onFocus={(event) => {
          entering.current = true;
          enter();
          event.preventDefault();
          event.currentTarget.select();
        }}
        onDoubt={setDoubt}
        onValueChange={onChange}
        placeholder={refused ?? props.placeholder}
        size="sm"
        value={refused === null ? value : null}
      />
      {share ? <span className={styles.share}>{share}</span> : null}
      {refused === null ? null : <Refusal />}
      {doubt !== null && doubt === value ? <Doubt cents={doubt} /> : null}
    </span>
  );
}

/**
 * True while a date on screen is not the one the form has, whatever put it there. The person is
 * taken to it, and nothing is written with the date from before.
 */
export function dateWaits(form: HTMLFormElement | null): boolean {
  const field = form?.querySelector<HTMLInputElement>("[data-unsettled]");
  field?.focus();
  return Boolean(field);
}

/** A field for a small number. */
export function Few({ children }: { children: ReactElement }): ReactElement {
  return <span className={styles.count}>{children}</span>;
}

const FULL = 10;
type DateBoxProps = {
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
};

type DateText = {
  text: string;
  /** What the form has, as it is written. */
  written: string;
  wrong: boolean;
  settle: (typed: string) => void;
  type: (next: string, isFilled: boolean) => void;
};
/** What is being typed, and the date that the form gets from it. */
function useDateText({ value, near, past, onCommit, onPending }: DateBoxProps): DateText {
  const { today } = useStore();
  const written = value ? formatDateOnlyBR(value) : "";
  const [text, setText] = useState(written);
  const [seen, setSeen] = useState(written);
  const [wrong, setWrong] = useState(false);
  /** The change on its way is the form's answer to a text that is no date. */
  const [refused, setRefused] = useState(false);
  if (seen !== written) {
    setSeen(written);
    // What could not be read stays there to be corrected, but it is no date for the form.
    if (refused) setRefused(false);
    else {
      setText(written);
      setWrong(false);
    }
  }
  const settle = (typed: string): void => {
    onPending?.(false);
    if (typed === written) return;
    if (!typed) {
      onCommit("");
      return;
    }
    const iso = past
      ? readDate(typed, { near: today, past })
      : readDate(typed, { near: near ?? (value || today) });
    if (!iso) {
      setWrong(true);
      setRefused(value !== "");
      onCommit("");
      return;
    }
    setText(formatDateOnlyBR(iso));
    if (iso !== value) onCommit(iso);
  };
  const type = (next: string, isFilled: boolean): void => {
    setText(next);
    setWrong(false);
    setRefused(false);
    // Filled by the browser or a password manager, nobody leaves the field afterwards.
    if (isFilled) {
      settle(next);
      return;
    }
    const iso = next.length === FULL ? readDate(next, { near: value }) : null;
    onPending?.(!iso && next !== written);
    if (iso && iso !== value) onCommit(iso);
  };
  return { text, written, wrong, settle, type };
}

function dateHint(
  { value, near, onPending }: DateBoxProps,
  { text, written, wrong, today }: DateText & { today: string },
): string | null {
  if (wrong) return missingDay(text, near ?? today) ?? copyPt.ledgerDateHelp;
  // A form that follows what is being typed has its own words for the odd year.
  const odd = !onPending && text === written && value !== "" && !plausible(value, today);
  return odd ? formatMessage(copyPt.ledgerOddYear, yearOf(value)) : null;
}

/** Typed date: "30/08" is enough. An odd year is accepted and pointed out, never refused. */
export function DateBox(props: DateBoxProps): ReactElement {
  const { id, label, placeholder = copyPt.ddMmYyyyLabel, bare = false, disabled = false } = props;
  const { today } = useStore();
  const typed = useDateText(props);
  const { text, written, wrong, settle, type } = typed;
  const entering = useRef(false);
  const hint = dateHint(props, { ...typed, today });
  return (
    <span className={styles.date}>
      <Input
        aria-label={label}
        autoComplete="off"
        disabled={disabled}
        id={id}
        inputMode="numeric"
        invalid={wrong}
        onBlur={() => settle(text)}
        // The button of the form reads it: see `dateWaits`.
        data-unsettled={text !== written || undefined}
        onChange={(event) => {
          const field = event.currentTarget;
          type(maskDateBR(field.value), field !== document.activeElement);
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
            settle(text);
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

/** Goes back or forward one month at a time, and says beside it how far it went. */
export function MonthStep({
  value,
  onChange,
  label,
  title,
  idle = copyPt.ledgerNoShift,
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  /** Said on the left, over what it says, with the buttons across from both. */
  title?: string;
  /** What it says while nothing moved, where no label tells what it moves. */
  idle?: string;
}): ReactElement {
  const size = plural(Math.abs(value), [copyPt.ledgerMonthOne, copyPt.blocksMonths]);
  let words = idle;
  if (value !== 0)
    words = formatMessage(value > 0 ? copyPt.ledgerForward : copyPt.ledgerBackward, size);
  return (
    <div
      aria-label={label}
      className={styles.step}
      data-titled={title ? true : undefined}
      role="group"
    >
      {title ? <b>{title}</b> : null}
      <span>
        <button
          aria-label={copyPt.ledgerMonthBefore}
          onClick={() => onChange(value - 1)}
          type="button"
        >
          −
        </button>
        <button
          aria-label={copyPt.ledgerMonthAfter}
          onClick={() => onChange(value + 1)}
          type="button"
        >
          +
        </button>
      </span>
      <output>{words}</output>
    </div>
  );
}

/** A due date and the months it goes back or ahead, as one control. */
export function DueStep({
  id,
  value,
  months,
  fixed,
  onCommit,
  onStep,
}: {
  id: string;
  value: string;
  months: number;
  /** The date was agreed, so it only changes with the agreement. */
  fixed: boolean;
  onCommit: (iso: string) => void;
  onStep: (months: number) => void;
}): ReactElement {
  return (
    <div className={styles.due}>
      <DateBox disabled={fixed} id={id} onCommit={onCommit} value={value} />
      {fixed ? null : (
        <MonthStep
          idle={copyPt.ledgerShiftIdle}
          label={copyPt.ledgerShiftDue}
          onChange={onStep}
          value={months}
        />
      )}
    </div>
  );
}
