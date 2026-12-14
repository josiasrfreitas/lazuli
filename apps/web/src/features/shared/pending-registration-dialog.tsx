"use client";
import { formatMessage } from "../../i18n/format-message";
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
import { ArrowLeft, ArrowRight, Check, CircleAlert, Clock3, Trash2 } from "lucide-react";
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
import styles from "./pending-registration.module.css";

type PendingRegistrationProps = {
  entity: "lead" | "aluno";
  pendingItems: string[];
  onReviewPending?: ((index: number) => void) | undefined;
  blockingItems?: { label: string; onResolve: () => void }[];
  pending: boolean;
  error?: string | undefined;
  onBack: () => void;
  onConfirm: () => void;
  onDiscard?: (() => void) | undefined;
};

const SURFACE_SELECTOR = '[data-slot="dialog-content"], [data-slot="sheet-content"]';

/**
 * "Salvar com pendências?" for a registration being closed. Inside an open dialog it never
 * stacks a second modal: the review rises over that same dialog, which pauses behind a veil.
 * Without a surrounding dialog it keeps the standalone dialog.
 */
export function PendingRegistrationDialog(props: PendingRegistrationProps): ReactJSX.Element {
  const anchor = useRef<HTMLSpanElement>(null);
  const [surface, setSurface] = useState<HTMLElement | null | undefined>();
  useLayoutEffect(() => {
    setSurface(activeSurface(anchor.current));
  }, []);
  if (surface === undefined) return <span ref={anchor} hidden />;
  if (surface === null) return <StandalonePending {...props} />;
  return createPortal(<InlinePending {...props} surface={surface} />, surface);
}

/** The dialog being closed: the one holding the anchor, else the topmost open one. */
function activeSurface(anchor: HTMLElement | null): HTMLElement | null {
  const own = anchor?.closest<HTMLElement>(SURFACE_SELECTOR);
  if (own) return own;
  const open = [...document.querySelectorAll<HTMLElement>(SURFACE_SELECTOR)].filter(
    (surface) => !Object.hasOwn(surface.dataset, "endingStyle"),
  );
  return open.at(-1) ?? null;
}

function InlinePending({
  surface,
  ...props
}: PendingRegistrationProps & { surface: HTMLElement }): ReactJSX.Element {
  const { entity, pendingItems, blockingItems = [], pending, onBack } = props;
  const titleId = useId();
  const descriptionId = useId();
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!root) return;
    const paused = [...surface.children].filter(
      (child): child is HTMLElement =>
        child instanceof HTMLElement && child !== root && !child.inert,
    );
    for (const child of paused) child.inert = true;
    return () => {
      for (const child of paused) child.inert = false;
    };
  }, [surface, root]);
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    heading.current?.focus({ preventScroll: true });
    return () => {
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== "Escape") return;
    // Esc returns to the form; it must not also reach the dialog and ask to close again.
    event.stopPropagation();
    event.nativeEvent.stopImmediatePropagation();
    if (!pending) onBack();
  }
  const copy = headingCopy({
    entity,
    blocked: blockingItems.length > 0,
    hasPendingItems: pendingItems.length > 0,
  });
  return (
    <div ref={setRoot} className={styles.layer} onKeyDown={onKeyDown}>
      <div className={styles.veil} aria-hidden="true" onClick={() => !pending && onBack()} />
      <div
        role="alertdialog"
        aria-modal="false"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className={styles.panel}
      >
        <div className={styles.message}>
          <h2 id={titleId} ref={heading} tabIndex={-1} className={styles.title}>
            {copy.title}
          </h2>
          <p id={descriptionId} className={styles.description}>
            {copy.description}
          </p>
        </div>
        <PendingRegistrationBody
          pendingItems={pendingItems}
          onReviewPending={props.onReviewPending}
          blockingItems={blockingItems}
          error={props.error}
          pending={pending}
        />
        <PendingRegistrationActions
          pending={pending}
          onResolve={blockingItems[0]?.onResolve}
          hasPendingItems={pendingItems.length > 0}
          onBack={onBack}
          onConfirm={props.onConfirm}
          onDiscard={props.onDiscard}
        />
      </div>
    </div>
  );
}

function StandalonePending({
  entity,
  pendingItems,
  onReviewPending,
  blockingItems = [],
  pending,
  error,
  onBack,
  onConfirm,
  onDiscard,
}: PendingRegistrationProps): ReactJSX.Element {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onBack();
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent className="md:max-w-2xl">
          <PendingRegistrationHeading
            entity={entity}
            blocked={blockingItems.length > 0}
            hasPendingItems={pendingItems.length > 0}
          />
          <PendingRegistrationBody
            pendingItems={pendingItems}
            onReviewPending={onReviewPending}
            blockingItems={blockingItems}
            error={error}
            pending={pending}
          />
          <PendingRegistrationActions
            pending={pending}
            onResolve={blockingItems[0]?.onResolve}
            hasPendingItems={pendingItems.length > 0}
            onBack={onBack}
            onConfirm={onConfirm}
            onDiscard={onDiscard}
          />
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function headingCopy({
  entity,
  blocked,
  hasPendingItems,
}: {
  entity: PendingRegistrationProps["entity"];
  blocked: boolean;
  hasPendingItems: boolean;
}): { title: string; description: string } {
  if (blocked)
    return { title: copyPt.beforeClosing, description: copyPt.completeTheEssentialsToSave };
  if (hasPendingItems)
    return {
      title: formatMessage(copyPt.formatSaveWithPendingItems, entity),
      description: copyPt.youCanWorkOutTheLooseEndsLater,
    };
  return {
    title: formatMessage(copyPt.formatSaveBeforeClosing, entity),
    description: copyPt.changesHaveNotYetBeenSaved,
  };
}

function PendingRegistrationHeading({
  entity,
  blocked,
  hasPendingItems,
}: {
  entity: PendingRegistrationProps["entity"];
  blocked: boolean;
  hasPendingItems: boolean;
}): ReactJSX.Element {
  const { title, description } = headingCopy({ entity, blocked, hasPendingItems });
  return (
    <DialogHeader>
      <DialogTitle size={entity === "aluno" ? "lg" : "md"}>{title}</DialogTitle>
      <DialogDescription>{description}</DialogDescription>
    </DialogHeader>
  );
}

function PendingRegistrationBody({
  pendingItems,
  onReviewPending,
  blockingItems,
  error,
  pending,
}: {
  pendingItems: string[];
  onReviewPending?: ((index: number) => void) | undefined;
  blockingItems: { label: string; onResolve: () => void }[];
  error: string | undefined;
  pending: boolean;
}): ReactJSX.Element {
  return (
    <DialogBody>
      <BlockingRegistrationItems blockingItems={blockingItems} pending={pending} />
      <DeferredRegistrationItems
        pendingItems={pendingItems}
        pending={pending}
        onReviewPending={onReviewPending}
      />
      {error && (
        <p className="mt-3 text-caption text-destructive" role="alert">
          {error}
        </p>
      )}
    </DialogBody>
  );
}

function PendingRegistrationActions({
  pending,
  onResolve,
  hasPendingItems,
  onBack,
  onConfirm,
  onDiscard,
}: {
  pending: boolean;
  onResolve: (() => void) | undefined;
  hasPendingItems: boolean;
  onBack: () => void;
  onConfirm: () => void;
  onDiscard: (() => void) | undefined;
}): ReactJSX.Element {
  return (
    <DialogFooter className="sm:flex-wrap">
      {onDiscard && (
        <Button variant="ghost" disabled={pending} onClick={onDiscard}>
          <Trash2 /> {copyPt.discardAndClose}
        </Button>
      )}
      <Button variant="secondary" disabled={pending} onClick={onBack}>
        <ArrowLeft /> {copyPt.back2}
      </Button>
      {onResolve ? (
        <Button disabled={pending} onClick={onResolve}>
          {copyPt.reviewData} <ArrowRight />
        </Button>
      ) : (
        <Button loading={pending} onClick={onConfirm}>
          <Check /> {hasPendingItems ? copyPt.saveWithToDos : copyPt.saveAndClose}
        </Button>
      )}
    </DialogFooter>
  );
}

function BlockingRegistrationItems({
  blockingItems,
  pending,
}: {
  blockingItems: NonNullable<PendingRegistrationProps["blockingItems"]>;
  pending: boolean;
}): ReactJSX.Element | null {
  if (blockingItems.length === 0) return null;
  return (
    <section
      className="mt-5 rounded-lg border border-border p-4"
      aria-label={copyPt.compulsoryInformationPending}
    >
      <h3 className="flex items-center gap-2 font-semibold text-heading">
        <CircleAlert className="size-5 shrink-0 text-warning" aria-hidden="true" />
        {copyPt.compulsoryInformationPending}
        <span className="ml-auto text-sm">{blockingItems.length}</span>
      </h3>
      <ul className="mt-2 divide-y divide-border">
        {blockingItems.map((item, index) => (
          <li
            key={`${item.label}-${index}`}
            className="flex items-center justify-between gap-3 py-2 text-sm"
          >
            <span>{item.label}</span>
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={pending}
              aria-label={`Preencher: ${item.label}`}
              onClick={item.onResolve}
            >
              <ArrowRight aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function DeferredRegistrationItems({
  pendingItems,
  pending,
  onReviewPending,
}: Pick<
  PendingRegistrationProps,
  "pendingItems" | "pending" | "onReviewPending"
>): ReactJSX.Element | null {
  if (pendingItems.length === 0) return null;
  return (
    <section
      className="mt-4 rounded-lg border border-border p-4"
      aria-label={copyPt.youCanStayForAWhile}
    >
      <h3 className="flex items-center gap-2 font-semibold text-muted-foreground">
        <Clock3 className="size-5" aria-hidden="true" />
        {copyPt.youCanStayForAWhile}
      </h3>
      <ul className="mt-2 divide-y divide-border">
        {pendingItems.map((item, index) => (
          <li key={item} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span>{item}</span>
            {onReviewPending && (
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={pending}
                aria-label={`Revisar: ${item}`}
                onClick={() => onReviewPending(index)}
              >
                <ArrowRight aria-hidden="true" />
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
