import type { ReactElement } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@lazuli/ui";
import styles from "./pedagogical.module.css";

export function Dropdown<T extends string>({
  label,
  options,
  value,
  change,
}: {
  label: string;
  options: Record<T, string>;
  value: T;
  change: (value: T) => void;
}): ReactElement {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <Select<T>
        items={options}
        value={value}
        onValueChange={(next) => {
          if (next !== null) change(next);
        }}
      >
        <SelectTrigger size="sm" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries<string>(options).map(([id, name]) => (
            <SelectItem key={id} value={id}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  );
}
