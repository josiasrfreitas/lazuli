"use client";
import { useId, type ReactElement, type ReactNode } from "react";
import { Button } from "@lazuli/ui";
import copyPt from "../../../i18n/pt";
import styles from "./panel.module.css";

/** A titled surface of the teacher record; the heading names the region. */
export function RecordPanel({
  title,
  heading: Heading = "h2",
  aside,
  busy = false,
  children,
}: {
  title: string;
  /** "h3" inside a region that already has its own title. */
  heading?: "h2" | "h3";
  aside?: ReactNode;
  busy?: boolean;
  children: ReactNode;
}): ReactElement {
  const headingId = useId();
  return (
    <section className={styles.panel} aria-labelledby={headingId} aria-busy={busy}>
      <header className={styles.header}>
        <Heading id={headingId}>{title}</Heading>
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
