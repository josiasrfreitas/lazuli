"use client";
import type { FormEvent, KeyboardEvent, ReactElement, ReactNode } from "react";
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

type PanelProps = {
  title: string;
  note?: ReactNode;
  children: ReactNode;
  /** What the button is about to write, in words. */
  sentence?: ReactNode;
  action?: string;
  tone?: "primary" | "destructive";
  ready?: boolean;
  onSubmit?: () => void;
  /** Somebody is writing in a field: what is wrong with it waits until they leave. */
  onTyping?: (typing: boolean) => void;
  aside?: ReactNode;
  /** A choice that goes with the button, so it never hides below the fold. */
  extra?: ReactNode;
  closable?: boolean;
  /** Where closing it goes: back to the enrollment in course, or to the list alone. */
  leaves?: "home" | "closed";
  /** Tasks that are not saved yet say so beside their button. */
  saves?: boolean;
  /** The buttons of the footer take only the room of their words. */
  fit?: boolean;
  /** Something open inside it, which Escape closes first. */
  onEscape?: (() => void) | undefined;
  /** Takes the whole screen of a phone, with the sentence among the choices. */
  whole?: boolean;
  /** What the button says while it saves. */
  busy?: string;
};

type Failure = ReturnType<typeof useStore>["failure"];
/** What the panel has to say of the last try to save. */
function useFailure(): Failure {
  // What the sheet could not save is said there, and not behind it as well.
  const { failure, sheet } = useStore();
  const isTold = typeof failure === "object" && failure?.done;
  // What was already done is told by the whole panel, once.
  return sheet || isTold ? null : failure;
}

/** An option taken with the keyboard is neither typed nor clicked. */
const isTaken = ({ key, target }: KeyboardEvent): boolean =>
  key === "Enter" && target instanceof Element && target.getAttribute("aria-expanded") === "true";
/** Escape in a window over the panel closes only the window. */
const isLeaving = (event: KeyboardEvent): boolean =>
  event.key === "Escape" &&
  event.currentTarget.contains(event.target as Node) &&
  !event.defaultPrevented;

/** One task at a time, always with the list beside it showing the result. */
export function Panel(props: PanelProps): ReactElement {
  const { title, note, children, sentence, ready = true, onSubmit, closable = true } = props;
  const { whole, saves, leaves = "home" } = props;
  const { open, saving, readOnly, dismiss } = useStore();
  const failure = useFailure();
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
      onBlur={() => props.onTyping?.(false)}
      onInput={({ target }) => {
        if (target === document.activeElement) props.onTyping?.(true);
      }}
      onClick={(event) => {
        if (isChoice(event.target)) changed();
      }}
      onKeyDown={(event) => {
        if (isTaken(event)) changed();
        if (!isLeaving(event)) return;
        if (props.onEscape) props.onEscape();
        else if (closable) open({ kind: leaves });
      }}
      onSubmit={submit}
    >
      <header>
        <div>
          <h2>{title}</h2>
          {note ? <p>{note}</p> : null}
        </div>
        {closable ? <Close leaves={leaves} /> : null}
      </header>
      <div className={styles.body}>
        {children}
        {whole && sentence ? (
          <p aria-live="polite" className={`${styles.sentence} ${styles.within}`}>
            {sentence}
          </p>
        ) : null}
      </div>
      <PanelFoot {...props} blocked={blocked} failure={failure} ready={ready} />
    </form>
  );
}

function Close({ leaves }: { leaves: "home" | "closed" }): ReactElement {
  const { open } = useStore();
  return (
    <Button
      aria-label={copyPt.close}
      onClick={() => open({ kind: leaves })}
      size="icon-sm"
      type="button"
      variant="ghost"
    >
      <X aria-hidden="true" />
    </Button>
  );
}

function Refused({ failure }: { failure: NonNullable<Failure> }): ReactElement {
  const { dismiss } = useStore();
  if (failure === "signed-out")
    return (
      <div className={styles.failed}>
        <SessionExpired onSignedIn={dismiss} />
      </div>
    );
  return (
    <p className={styles.failed} role="alert">
      {failure === "failed" ? copyPt.ledgerSaveFailed : failure.text}
    </p>
  );
}

type FootProps = PanelProps & { blocked: boolean; failure: Failure; ready: boolean };
/** What stands in the way, what is about to be written and the button that writes it. */
function PanelFoot(props: FootProps): ReactElement | null {
  const { sentence, action, aside, extra, blocked, failure, fit } = props;
  const { unsure } = useStore();
  if (!action && !aside) return null;
  return (
    <footer data-fit={fit || undefined}>
      {failure ? <Refused failure={failure} /> : null}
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
      {action ? <SaveButton {...props} /> : null}
      {aside}
    </footer>
  );
}

function SaveButton({
  action,
  tone = "primary",
  busy = copyPt.savingEllipsis,
  ready,
  blocked,
}: FootProps): ReactElement {
  const { saving, unsure } = useStore();
  return (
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
