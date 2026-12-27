"use client";
import { useEffect, useRef, type ReactElement } from "react";
import { PartyPicker } from "~/features/contracts/party-picker";
import styles from "./inputs.module.css";

export type Payer = { id: string; name: string };
const nothing = (): void => {};

/** Only where neither the record nor the contract says who pays. */
export function PayerPick({
  value,
  onChange,
}: {
  value: Payer | null;
  onChange: (payer: Payer | null) => void;
}): ReactElement {
  const chosen = value && { id: value.id, label: value.name };
  const field = useRef<HTMLDivElement>(null);
  const picked = useRef(false);
  // The search leaves with the choice, and what is there to focus is the way to change it.
  useEffect(() => {
    if (chosen && picked.current) field.current?.querySelector("button")?.focus();
    picked.current = false;
  });
  return (
    <div className={styles.field} data-wide ref={field}>
      <PartyPicker
        draftValue={chosen ?? undefined}
        kind="payer"
        onChange={(option) => {
          picked.current = option !== null;
          onChange(option && { id: option.id, name: option.label });
        }}
        onClear={() => onChange(null)}
        onCreate={nothing}
        onSearchChange={nothing}
        value={chosen}
      />
    </div>
  );
}
