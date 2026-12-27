"use client";
import type { ReactElement } from "react";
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
  return (
    <div className={styles.field} data-wide>
      <PartyPicker
        draftValue={chosen ?? undefined}
        kind="payer"
        onChange={(option) => onChange(option && { id: option.id, name: option.label })}
        onClear={() => onChange(null)}
        onCreate={nothing}
        onSearchChange={nothing}
        value={chosen}
      />
    </div>
  );
}
