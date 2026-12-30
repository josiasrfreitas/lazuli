import type { ReactElement, ReactNode } from "react";
import { Checkbox } from "@lazuli/ui";
import styles from "./panel.module.css";

export function Check({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  children: ReactNode;
}): ReactElement {
  return (
    <label className={`${styles.check} ${styles.enter}`}>
      <span className="flex items-start gap-2">
        <Checkbox checked={checked} onCheckedChange={onChange} />
        <span>{children}</span>
      </span>
    </label>
  );
}
