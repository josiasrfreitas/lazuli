"use client";
import copyPt from "../i18n/pt.json";
import {
  useLayoutEffect,
  useRef,
  type ClipboardEvent,
  type FocusEventHandler,
  type KeyboardEvent,
  type MouseEventHandler,
  type PointerEventHandler,
  type ReactElement,
} from "react";

import {
  appendCurrencyDigit,
  formatCurrencyCents,
  parseCurrencyDigits,
  readWrittenAmount,
  removeCurrencyDigit,
} from "../lib/currency-input-value";
import { Input, type InputProps } from "./input";

export type CurrencyInputProps = Omit<
  InputProps,
  "defaultValue" | "inputMode" | "onChange" | "type" | "value"
> & {
  /** Controlled value in centavos; null leaves the input empty. */
  value: number | null;
  onValueChange: (cents: number | null) => void;
  /** A pasted text that could mean another amount: the form shows what was understood. */
  onDoubt?: (cents: number) => void;
};

function moveCaretToEnd(input: HTMLInputElement): void {
  const end = input.value.length;
  input.setSelectionRange(end, end);
}

type SelectionHandlers = {
  onFocus: FocusEventHandler<HTMLInputElement>;
  onPointerDown: PointerEventHandler<HTMLInputElement>;
  onClick: MouseEventHandler<HTMLInputElement>;
};

/**
 * Arriving at the field selects the whole amount, so typing replaces it. Once inside, a click
 * puts the caret at the end, where digits come in and go out.
 */
function useAmountSelection(
  value: number | null,
  { onClick, onFocus, onPointerDown }: Pick<InputProps, keyof SelectionHandlers>,
): SelectionHandlers & { edited: () => void } {
  /** The focused input while nobody has typed in it yet. */
  const untouched = useRef<HTMLInputElement | null>(null);
  /** The click still to come belongs to the gesture that brought the focus. */
  const arriving = useRef(false);
  // A quote that arrives after the focus moves the caret; it has to be replaceable too.
  useLayoutEffect(() => {
    const input = untouched.current;
    if (input && input === document.activeElement) input.select();
  }, [value]);
  return {
    onFocus: (event) => {
      onFocus?.(event);
      if (event.defaultPrevented) return;
      untouched.current = event.currentTarget;
      arriving.current = true;
      event.currentTarget.select();
    },
    onPointerDown: (event) => {
      onPointerDown?.(event);
      if (event.currentTarget === document.activeElement) arriving.current = false;
    },
    onClick: (event) => {
      onClick?.(event);
      if (event.defaultPrevented) return;
      if (arriving.current) event.currentTarget.select();
      else {
        untouched.current = null;
        moveCaretToEnd(event.currentTarget);
      }
      arriving.current = false;
    },
    edited: () => {
      untouched.current = null;
      arriving.current = false;
    },
  };
}

function selectedAll(input: HTMLInputElement): boolean {
  return (
    input.value.length > 0 &&
    input.selectionStart === 0 &&
    input.selectionEnd === input.value.length
  );
}

function nextKeyValue(
  event: KeyboardEvent<HTMLInputElement>,
  value: number | null,
): number | null | undefined {
  const current = selectedAll(event.currentTarget) ? null : value;
  if (/^\d$/u.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
    return appendCurrencyDigit(current, event.key);
  }
  if (event.key === "Backspace" || event.key === "Delete") {
    return selectedAll(event.currentTarget) ? null : removeCurrencyDigit(value);
  }
  return undefined;
}

function handleCurrencyChange(
  input: HTMLInputElement,
  state: {
    inputType: string | undefined;
    value: number | null;
    onValueChange: CurrencyInputProps["onValueChange"];
    onWritten: (text: string) => void;
  },
): void {
  if (!input.value) {
    state.onValueChange(null);
    return;
  }
  if (state.inputType?.startsWith("delete")) {
    state.onValueChange(removeCurrencyDigit(state.value));
    return;
  }
  // A phone keyboard adds to what is there, or replaces all of it, one digit at a time.
  const shown = formatCurrencyCents(state.value);
  const typed = (shown !== "" && input.value.startsWith(shown)) || /^\d$/u.test(input.value);
  if (!typed) {
    state.onWritten(input.value);
    return;
  }
  const cents = parseCurrencyDigits(input.value);
  if (cents !== undefined) state.onValueChange(cents);
}

function handleCurrencyPaste(
  event: ClipboardEvent<HTMLInputElement>,
  state: {
    disabled: boolean | undefined;
    onPaste: CurrencyInputProps["onPaste"];
    onWritten: (text: string) => void;
    readOnly: boolean | undefined;
  },
): void {
  state.onPaste?.(event);
  if (event.defaultPrevented || state.readOnly || state.disabled) return;
  event.preventDefault();
  state.onWritten(event.clipboardData.getData("text"));
}

/** BRL input: each typed digit shifts the value by one decimal place. */
export function CurrencyInput({
  disabled,
  onClick,
  onFocus,
  onKeyDown,
  onPaste,
  onPointerDown,
  onValueChange,
  onDoubt,
  placeholder = copyPt.r000,
  readOnly,
  value,
  ...props
}: CurrencyInputProps): ReactElement {
  const { edited, ...selection } = useAmountSelection(value, { onClick, onFocus, onPointerDown });
  const change = (cents: number | null): void => {
    edited();
    onValueChange(cents);
  };
  const readWritten = (text: string): void => {
    const written = readWrittenAmount(text);
    if (written === undefined) return;
    // Where nobody shows what was understood, a text with two readings is not taken.
    if (written?.doubtful && !onDoubt && !/^\s*\d+\s*$/u.test(text)) return;
    change(written && written.cents);
    if (written?.doubtful) onDoubt?.(written.cents);
  };
  const pasteState = { onPaste, readOnly, disabled, onWritten: readWritten };
  return (
    <Input
      {...props}
      data-currency-input=""
      disabled={disabled}
      inputMode="numeric"
      onChange={(event) => {
        if (readOnly || disabled) return;
        handleCurrencyChange(event.currentTarget, {
          inputType: (event.nativeEvent as InputEvent).inputType,
          value,
          onValueChange: change,
          onWritten: readWritten,
        });
      }}
      {...selection}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented || readOnly || disabled || event.nativeEvent.isComposing) return;
        const next = nextKeyValue(event, value);
        if (next === undefined) return;
        event.preventDefault();
        change(next);
      }}
      onPaste={(event) => handleCurrencyPaste(event, pasteState)}
      placeholder={placeholder}
      readOnly={readOnly}
      type="text"
      value={formatCurrencyCents(value)}
    />
  );
}
