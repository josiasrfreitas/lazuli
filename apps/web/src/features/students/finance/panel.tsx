"use client";
import type { FormEvent, ReactElement, ReactNode } from "react";
import { Button } from "@lazuli/ui";
import { LoaderCircle, X } from "lucide-react";
import { SessionExpired } from "../../shared/session-expired";
import copyPt from "../../../i18n/pt";
import { dateWaits } from "./inputs";
import { useStore } from "./store";
import styles from "./panel.module.css";

/** A button that answers something: neither the one that saves nor one that opens a part. */
function isChoice(target: EventTarget): boolean {
  if (!(target instanceof Element)) return false;
  const pressed = target.closest("button, [role='option'], [role='radio'], [role='checkbox']");
  return pressed !== null && !pressed.matches("[aria-expanded], [type='submit']");
}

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
  saves = false,
  whole = false,
  busy = copyPt.savingEllipsis,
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
  /** Tasks that are not saved yet say so beside their button. */
  saves?: boolean;
  /** Takes the whole screen of a phone, with the sentence among the choices. */
  whole?: boolean;
  /** What the button says while it saves. */
  busy?: string;
}): ReactElement {
  const { open, saving, unsure, readOnly, dismiss, sheet, ...store } = useStore();
  // What the sheet could not save is said there, and not behind it as well.
  const { failure: refused } = store;
  const isTold = typeof refused === "object" && refused?.done;
  // What was already done is told by the whole panel, once.
  const failure = sheet || isTold ? null : refused;
  const blocked = readOnly && !saves;
  // What was refused is no longer what is filled in. A lost session stays until somebody signs in.
  const changed = (): void => {
    if (failure && failure !== "signed-out") dismiss();
  };
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (ready && !saving && !blocked && !dateWaits(event.currentTarget)) onSubmit?.();
  };
  return (
    <form
      className={styles.panel}
      data-whole={whole || undefined}
      noValidate
      onChange={changed}
      onClick={(event) => {
        if (isChoice(event.target)) changed();
      }}
      onKeyDown={(event) => {
        // An option taken with the keyboard is neither typed nor clicked.
        const { target } = event;
        if (
          event.key === "Enter" &&
          target instanceof Element &&
          target.getAttribute("aria-expanded") === "true"
        )
          changed();
        // Escape in a window over the panel closes only the window.
        const here = event.currentTarget.contains(event.target as Node);
        if (event.key === "Escape" && here && closable && !event.defaultPrevented)
          open({ kind: "home" });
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
            aria-label={copyPt.close}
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
      <div className={styles.body}>
        {children}
        {whole && sentence ? (
          <p aria-live="polite" className={`${styles.sentence} ${styles.within}`}>
            {sentence}
          </p>
        ) : null}
      </div>
      {action || aside ? (
        <footer>
          {failure === "signed-out" ? (
            <div className={styles.failed}>
              <SessionExpired onSignedIn={dismiss} />
            </div>
          ) : failure ? (
            <p className={styles.failed} role="alert">
              {failure === "failed" ? copyPt.ledgerSaveFailed : failure.text}
            </p>
          ) : null}
          {unsure ? (
            <p className={styles.notice} role="status">
              {copyPt.ledgerUnsure}
            </p>
          ) : null}
          {sentence ? (
            <p aria-live="polite" className={styles.sentence}>
              {sentence}
            </p>
          ) : null}
          {extra}
          {action && blocked ? <p className={styles.quiet}>{copyPt.ledgerReadOnly}</p> : null}
          {action ? (
            <Button
              aria-busy={saving || undefined}
              disabled={!ready || blocked || saving}
              size="sm"
              type="submit"
              variant={tone}
            >
              {saving ? (
                <>
                  <LoaderCircle aria-hidden="true" className="animate-spin" />
                  {unsure ? copyPt.checking : busy}
                </>
              ) : (
                action
              )}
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
