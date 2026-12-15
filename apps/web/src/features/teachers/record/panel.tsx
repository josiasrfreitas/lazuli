"use client";
import { useId, type ReactElement, type ReactNode } from "react";
import { Button } from "@lazuli/ui";
import copyPt from "../../../i18n/pt";
import styles from "./panel.module.css";

/** A titled surface of the teacher record; the heading names the region. */
export function RecordPanel({
  title,
  aside,
  busy,
  children,
}: {
  title: string;
  aside?: ReactNode;
  busy: boolean;
  children: ReactNode;
}): ReactElement {
  const heading = useId();
  return (
    <section className={styles.panel} aria-labelledby={heading} aria-busy={busy}>
      <header className={styles.header}>
        <h2 id={heading}>{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

export function PanelError({
  message,
  retry,
}: {
  message: string;
  retry: () => void;
}): ReactElement {
  return (
    <div role="alert" className={styles.failed}>
      <p>{message}</p>
      <Button size="sm" variant="secondary" onClick={() => retry()}>
        {copyPt.tryAgain2}
      </Button>
    </div>
  );
}
