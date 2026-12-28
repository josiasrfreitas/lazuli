"use client";
import { useState, type ReactElement } from "react";
import { CalendarDays } from "lucide-react";
import { Button, Input, type InputSize } from "@lazuli/ui";
import { CalendarDatePicker } from "~/features/class-records/calendar-date-picker";
import { formatDateOnlyBR } from "~/lib/format";
import { maskDateBR, parseDateBR } from "~/lib/masks";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import styles from "./date-field.module.css";

const FULL_LENGTH = 10;
const SHORT_DIGITS = 4;
const SHORT_YEAR_DIGITS = 6;
const YEAR_END = 4;
const YEARS_BACK = 10;
const YEARS_AHEAD = 6;

/** Accepts 30/08/2026, 30/08/26 and 30/08; the short form takes the year from `near`. */
export function readDate(text: string, near: string): string | null {
  const digits = text.replaceAll(/\D/gu, "");
  if (digits.length === SHORT_YEAR_DIGITS)
    return parseDateBR(`${digits.slice(0, SHORT_DIGITS)}20${digits.slice(SHORT_DIGITS)}`);
  if (digits.length === SHORT_DIGITS) return parseDateBR(`${digits}${near.slice(0, YEAR_END)}`);
  return parseDateBR(text);
}
/** Nobody bills for 2302: it is a slip of the keyboard until someone says otherwise. */
export function plausibleDate(iso: string, today: string): boolean {
  const distance = Number(iso.slice(0, YEAR_END)) - Number(today.slice(0, YEAR_END));
  return distance >= -YEARS_BACK && distance <= YEARS_AHEAD;
}

/** The first date still in question inside a form, focused so it can be fixed before saving. */
export function focusUnsettledDate(form: HTMLElement): boolean {
  const field = form.querySelector<HTMLInputElement>("[data-unsettled]");
  field?.focus();
  return field !== null;
}

function CalendarButton({
  label,
  date,
  today,
  onChange,
}: {
  label: string | undefined;
  date: string;
  today: string;
  onChange: (iso: string) => void;
}): ReactElement {
  return (
    <CalendarDatePicker
      date={date}
      today={today}
      onChange={onChange}
      trigger={
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={label ? `${copyPt.openCalendar}: ${label}` : copyPt.openCalendar}
        >
          <CalendarDays aria-hidden="true" />
        </Button>
      }
    />
  );
}

/** A whole date in an odd year can still be kept; without one there is no date yet. */
function Problem({
  doubt,
  onKeep,
}: {
  doubt: string | null;
  onKeep: (iso: string) => void;
}): ReactElement {
  return (
    <p role="alert" className={styles.problem}>
      {doubt ? (
        <>
          {formatMessage(copyPt.formatYearDoubt, doubt.slice(0, YEAR_END))}{" "}
          <Button type="button" variant="link" size="inline" onClick={() => onKeep(doubt)}>
            {formatMessage(copyPt.formatUseYear, doubt.slice(0, YEAR_END))}
          </Button>
        </>
      ) : (
        copyPt.dateIncomplete
      )}
    </p>
  );
}

/**
 * A typed date with the calendar beside it. It only reports whole, plausible dates; anything else
 * stays marked in the field, and `focusUnsettledDate` keeps the form from saving over it.
 */
export function DateField({
  id,
  label,
  value,
  today,
  onChange,
  invalid = false,
  size = "sm",
}: {
  id: string;
  /** Only where no visible label names the field. */
  label?: string;
  value: string | null;
  today: string;
  onChange: (iso: string) => void;
  invalid?: boolean;
  size?: InputSize;
}): ReactElement {
  const written = value ? formatDateOnlyBR(value) : "";
  const [text, setText] = useState(written);
  const [seen, setSeen] = useState(written);
  const [problem, setProblem] = useState<{ doubt: string | null } | null>(null);
  if (seen !== written) {
    setSeen(written);
    setText(written);
    setProblem(null);
  }
  function accept(iso: string): void {
    setText(formatDateOnlyBR(iso));
    setProblem(null);
    if (iso !== value) onChange(iso);
  }
  function type(raw: string): void {
    const next = maskDateBR(raw);
    setText(next);
    setProblem(null);
    const iso = next.length === FULL_LENGTH ? parseDateBR(next) : null;
    if (iso && plausibleDate(iso, today)) accept(iso);
  }
  function settle(): void {
    if (text === written) return;
    const iso = readDate(text, value ?? today);
    if (iso && plausibleDate(iso, today)) accept(iso);
    else setProblem({ doubt: iso });
  }
  return (
    <div className={styles.field}>
      <div className={styles.control}>
        <Input
          id={id}
          name={id}
          aria-label={label}
          size={size}
          className="pr-9 font-numeric"
          placeholder="dd/mm/aaaa"
          inputMode="numeric"
          autoComplete="off"
          maxLength={FULL_LENGTH}
          value={text}
          invalid={invalid || problem !== null}
          data-unsettled={problem === null ? undefined : ""}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => type(event.target.value)}
          onBlur={settle}
        />
        <div className={styles.calendar}>
          <CalendarButton date={value ?? today} label={label} onChange={accept} today={today} />
        </div>
      </div>
      {problem && <Problem doubt={problem.doubt} onKeep={accept} />}
    </div>
  );
}
