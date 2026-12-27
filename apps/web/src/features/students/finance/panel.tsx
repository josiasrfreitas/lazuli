"use client";
import type { FormEvent, ReactElement, ReactNode } from "react";
import { Button } from "@lazuli/ui";
import { X } from "lucide-react";
import copyPt from "../../../i18n/pt";
import { useStore } from "./store";
import styles from "./panel.module.css";

/** One task at a time, always with the list beside it showing the result. */
export function Panel({
  title,
  note,
  children,
  sentence,
  action,
  tone = "primary",
  ready = true,
  onSubmit,
  aside,
  extra,
  closable = true,
}: {
  title: string;
  note?: ReactNode;
  children: ReactNode;
  /** What the button is about to write, in words. */
  sentence?: ReactNode;
  action?: string;
  tone?: "primary" | "destructive";
  ready?: boolean;
  onSubmit?: () => void;
  aside?: ReactNode;
  /** A choice that goes with the button, so it never hides below the fold. */
  extra?: ReactNode;
  /** "narrow" closes only where the panel covers the list. */
  closable?: boolean | "narrow";
}): ReactElement {
  const { open, saving, locked, readOnly, failure, refresh } = useStore();
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (ready && !locked) onSubmit?.();
  };
  return (
    <form
      className={styles.panel}
      noValidate
      onKeyDown={(event) => {
        if (event.key === "Escape" && closable && !event.defaultPrevented) open({ kind: "home" });
      }}
      onSubmit={submit}
    >
      <header>
        <div>
          <h2>{title}</h2>
          {note ? <p>{note}</p> : null}
        </div>
        {closable ? (
          <Button
            aria-label={copyPt.ledgerCloseSheet}
            className={closable === "narrow" ? styles.narrow : undefined}
            onClick={() => open({ kind: "home" })}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <X aria-hidden="true" />
          </Button>
        ) : null}
      </header>
      <div className={styles.body}>{children}</div>
      {action || aside ? (
        <footer>
          {failure ? (
            <p className={styles.failed} role="alert">
              {failure === "conflict" ? copyPt.ledgerConflict : copyPt.ledgerSaveFailed}{" "}
              {failure === "conflict" ? (
                <button className={styles.link} onClick={refresh} type="button">
                  {copyPt.ledgerRefresh}
                </button>
              ) : null}
            </p>
          ) : null}
          {sentence ? (
            <p aria-live="polite" className={styles.sentence}>
              {sentence}
            </p>
          ) : null}
          {extra}
          {action && readOnly ? <p className={styles.quiet}>{copyPt.ledgerReadOnly}</p> : null}
          {action ? (
            <Button
              disabled={!ready || readOnly}
              loading={saving}
              size="sm"
              type="submit"
              variant={tone}
            >
              {action}
            </Button>
          ) : null}
          {aside}
        </footer>
      ) : null}
    </form>
  );
}

export function Line({
  label,
  children,
  strong = false,
}: {
  label: ReactNode;
  children: ReactNode;
  strong?: boolean;
}): ReactElement {
  return (
    <div className={styles.line} data-strong={strong || undefined}>
      <span>{label}</span>
      <span>{children}</span>
    </div>
  );
}

export function Notice({ children }: { children: ReactNode }): ReactElement {
  return (
    <p className={styles.notice} role="status">
      {children}
    </p>
  );
}
