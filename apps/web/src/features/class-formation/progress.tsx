import type { ReactElement } from "react";
import styles from "./forms.module.css";

export function FormationProgress({ label }: { label: string }): ReactElement {
  return (
    <div className={styles.progress} role="progressbar" aria-label={label}>
      <span />
    </div>
  );
}
