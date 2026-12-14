"use client";
import copyPt from "../../i18n/pt";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type JSX as ReactJSX,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Trash2 } from "lucide-react";
import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPortal,
  DialogTitle,
} from "@lazuli/ui";
import { hasMeaningfulInput } from "./discard-guard";
import styles from "./discard-confirmation.module.css";

export type DiscardCopy = {
  title: string;
  description: string;
  consequence: string;
  discard: string;
  keep: string;
};

const DEFAULT_COPY: DiscardCopy = {
  title: copyPt.discardChangesQuestion,
  description: copyPt.theCompletedOrChangedDataHasYetBeenSaved,
  consequence: copyPt.ifYouCloseNowTheseChangesWillBeLost,
  discard: copyPt.discardAndClose,
  keep: copyPt.keepFilling,
};

const SURFACE_SELECTOR = '[data-slot="dialog-content"], [data-slot="sheet-content"]';

type Placement = { kind: "pending" } | { kind: "inline"; surface: HTMLElement } | { kind: "page" };

type DiscardProps = {
  onKeep: () => void;
  onDiscard: () => void;
  copy?: DiscardCopy;
  /**
   * Asks even without typed text, for work the text rule cannot see: a pending upload or data
   * typed in an earlier step whose fields are no longer mounted.
   */
  significant?: boolean;
};

/**
 * "Descartar alterações?" for a form that is being closed.
 *
 * Inside an open dialog or sheet it never stacks a second modal: the confirmation rises from the
 * bottom of that same surface, over its footer, and the rest of the form pauses behind a veil.
 * It only asks when the shared rule in `discard-guard.ts` finds meaningful typed text (or the
 * caller marks the work `significant`); otherwise it discards at once, so a stray letter, a
 * switch, a check or a dropdown choice closes without friction. Without a surrounding dialog (a
 * page that is being left) it keeps the standalone confirmation dialog.
 */
export function DiscardRegistrationDialog({
  onKeep,
  onDiscard,
  copy = DEFAULT_COPY,
  significant = false,
}: DiscardProps): ReactJSX.Element | null {
  const anchor = useRef<HTMLSpanElement>(null);
  const decided = useRef(false);
  const [placement, setPlacement] = useState<Placement>({ kind: "pending" });
  useLayoutEffect(() => {
    if (decided.current) return;
    decided.current = true;
    const surface = activeSurface(anchor.current);
    if (!surface) return setPlacement({ kind: "page" });
    if (significant || hasMeaningfulInput(surface))
      return setPlacement({ kind: "inline", surface });
    onDiscard();
  }, [onDiscard, significant]);
  if (placement.kind === "pending") return <span ref={anchor} hidden />;
  if (placement.kind === "page")
    return <StandaloneDiscard onKeep={onKeep} onDiscard={onDiscard} copy={copy} />;
  return createPortal(
    <InlineDiscard onKeep={onKeep} onDiscard={onDiscard} copy={copy} surface={placement.surface} />,
    placement.surface,
  );
}

/** The dialog or sheet being closed: the one holding the anchor, else the topmost open one. */
function activeSurface(anchor: HTMLElement | null): HTMLElement | null {
  const own = anchor?.closest<HTMLElement>(SURFACE_SELECTOR);
  if (own) return own;
  const open = [...document.querySelectorAll<HTMLElement>(SURFACE_SELECTOR)].filter(
    (surface) => !Object.hasOwn(surface.dataset, "endingStyle"),
  );
  return open.at(-1) ?? null;
}

function useInertSiblings(surface: HTMLElement, own: HTMLElement | null): void {
  useEffect(() => {
    if (!own) return;
    const paused = [...surface.children].filter(
      (child): child is HTMLElement =>
        child instanceof HTMLElement && child !== own && !child.inert,
    );
    for (const child of paused) child.inert = true;
    return () => {
      for (const child of paused) child.inert = false;
    };
  }, [surface, own]);
}

function InlineDiscard({
  onKeep,
  onDiscard,
  copy,
  surface,
}: Required<Omit<DiscardProps, "significant">> & { surface: HTMLElement }): ReactJSX.Element {
  const titleId = useId();
  const descriptionId = useId();
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const keep = useRef<HTMLButtonElement>(null);
  useInertSiblings(surface, root);
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    keep.current?.focus({ preventScroll: true });
    return () => {
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== "Escape") return;
    // Esc steps back to the form; it must not also reach the dialog and ask to close again.
    event.stopPropagation();
    event.nativeEvent.stopImmediatePropagation();
    onKeep();
  }
  return (
    <div ref={setRoot} className={styles.layer} data-discard-confirmation="" onKeyDown={onKeyDown}>
      <div className={styles.veil} aria-hidden="true" onClick={onKeep} />
      <div
        role="alertdialog"
        aria-modal="false"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className={styles.panel}
      >
        <div className={styles.message}>
          <p id={titleId} className={styles.title}>
            {copy.title}
          </p>
          <p id={descriptionId} className={styles.description}>
            {copy.description} {copy.consequence}
          </p>
        </div>
        <div className={styles.actions}>
          <Button variant="destructive" size="sm" onClick={onDiscard}>
            <Trash2 aria-hidden="true" />
            {copy.discard}
          </Button>
          <Button ref={keep} size="sm" onClick={onKeep}>
            <ArrowLeft aria-hidden="true" />
            {copy.keep}
          </Button>
        </div>
      </div>
    </div>
  );
}

function StandaloneDiscard({
  onKeep,
  onDiscard,
  copy,
}: Required<Omit<DiscardProps, "significant">>): ReactJSX.Element {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onKeep();
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent className="md:max-w-lg">
          <DialogHeader>
            <DialogTitle>{copy.title}</DialogTitle>
            <DialogDescription>{copy.description}</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <p className="py-3 text-sm">{copy.consequence}</p>
          </DialogBody>
          <DialogFooter>
            <Button variant="destructive" onClick={onDiscard}>
              <Trash2 />
              {copy.discard}
            </Button>
            <Button onClick={onKeep}>
              <ArrowLeft />
              {copy.keep}
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
