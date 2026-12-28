"use client";
import { useRef, type ReactElement } from "react";
import { CurrencyInput, type CurrencyInputProps } from "@lazuli/ui";

/**
 * Entering a filled amount selects it, so typing replaces it. The shared field keeps the caret at
 * the end, and "250,00" followed by "230,00" would silently become R$ 25.000.230,00.
 */
export function MoneyField(props: CurrencyInputProps): ReactElement {
  const entering = useRef(false);
  return (
    <CurrencyInput
      {...props}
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
      onKeyUp={() => {
        entering.current = false;
      }}
    />
  );
}
