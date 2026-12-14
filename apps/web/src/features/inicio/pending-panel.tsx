"use client";

import copyPt from "../../i18n/pt";
import { formatMessage } from "../../i18n/format-message";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
} from "@lazuli/ui/components/alert";
import { Button } from "@lazuli/ui/components/button";
import { EmptyState } from "@lazuli/ui/components/empty-state";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetPortal,
  SheetBackdrop,
  SheetTitle,
} from "@lazuli/ui/components/sheet";
import { cn } from "@lazuli/ui/lib/utils";
import { CircleAlert, Inbox, ListTodo, Lock, RefreshCw, X } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent, type ReactElement, type RefObject } from "react";

import motion from "../catalog-blocks/motion.module.css";
import type { HomePreferences } from "./home/preferences";
import { Count, GroupList, PendingSummary, type GroupEditing } from "./pending-groups";
import type { PanelGroup } from "./pending-model";
import styles from "./inicio.module.css";

/*
 * Pendências of the Início (composition A): a secondary button in the header with the total, and a
 * panel that pushes the page from the right (a sheet on a narrow screen). Each group opens in place
 * to show its first cases; every case and the group's "see all" lead where `/` already leads.
 */

export type PendingState =
  | { status: "loading" }
  | { status: "error"; retry: () => void }
  | { status: "unavailable" }
  | {
      status: "ready";
      warning?: { labels: string[]; retry: () => void } | undefined;
      groups: PanelGroup[];
      total: number;
      attention: boolean;
    };

export const PANEL_ID = "inicio-pendencias";
const TITLE_ID = "inicio-pendencias-titulo";

/** The total beside the label: it glides to each new value; its slot never changes width. */
function CountSlot({ state }: { state: PendingState }): ReactElement {
  let content: ReactElement | string;
  if (state.status === "ready") content = state.warning ? "!" : <Count value={state.total} />;
  else if (state.status === "unavailable") content = "—";
  else
    content = (
      <span className={cn(styles.countPlaceholder, state.status === "loading" && motion.shimmer)} />
    );
  return (
    <span aria-hidden="true" className={styles.countSlot}>
      {content}
    </span>
  );
}

export function PendingButton({
  state,
  open,
  onToggle,
  buttonRef,
}: {
  state: PendingState;
  open: boolean;
  onToggle: () => void;
  buttonRef: RefObject<HTMLButtonElement | null>;
}): ReactElement {
  const ready = state.status === "ready" ? state : null;
  return (
    <span className={styles.pendingSlot}>
      <Button
        aria-controls={PANEL_ID}
        aria-expanded={open}
        aria-label={open ? copyPt.inicioPendingClose : copyPt.inicioPendingOpen}
        onClick={onToggle}
        ref={buttonRef}
        size="sm"
        variant="ghost"
      >
        <ListTodo aria-hidden="true" />
        <span aria-hidden="true">{copyPt.pendingItems}</span>
        {ready?.attention ? (
          <span aria-hidden="true" className={cn(styles.attentionDot, motion.pulse)} />
        ) : null}
        <CountSlot state={state} />
      </Button>
      <span aria-live="polite" className="sr-only">
        {ready?.warning ? copyPt.unableToLoadToDos : null}
        {ready && !ready.warning ? formatMessage(copyPt.inicioPendingAnnounce, ready.total) : null}
      </span>
    </span>
  );
}

function PanelSkeleton(): ReactElement {
  return (
    <div aria-label={copyPt.inicioPendingLoading} className={styles.groups} role="status">
      {Array.from({ length: 5 }, (_slot, index) => (
        <span className={cn(styles.groupSkeleton, motion.shimmer)} key={index} />
      ))}
    </div>
  );
}

export function PendingWarning({ state }: { state: PendingState }): ReactElement | null {
  if (state.status !== "ready" || !state.warning) return null;
  return (
    <Alert variant="destructive">
      <AlertContent>
        <AlertTitle>{copyPt.unableToLoadToDos}</AlertTitle>
        <AlertDescription>
          {state.warning.labels.map((label) => (
            <span className="block" key={label}>
              {label}
            </span>
          ))}
        </AlertDescription>
        <Button onClick={state.warning.retry} size="sm" variant="secondary">
          {copyPt.tryAgain2}
        </Button>
      </AlertContent>
    </Alert>
  );
}

/** The panel's body in each state: loading, failed, refused to the preview, empty, ready. */
export function PendingContent({
  state,
  preferences,
  editing,
}: {
  state: PendingState;
  preferences?: Pick<HomePreferences, "pendingOrder" | "pendingCollapsed"> | undefined;
  editing?: GroupEditing | null | undefined;
}): ReactElement {
  if (state.status === "loading") return <PanelSkeleton />;
  if (state.status === "error")
    return (
      <div className={motion.fade}>
        <Alert variant="destructive">
          <AlertIcon>
            <CircleAlert aria-hidden="true" />
          </AlertIcon>
          <AlertContent>
            <AlertTitle>{copyPt.unableToLoadToDos}</AlertTitle>
            <Button className="mt-3" onClick={state.retry} size="sm" variant="secondary">
              <RefreshCw aria-hidden="true" />
              {copyPt.tryAgain}
            </Button>
          </AlertContent>
        </Alert>
      </div>
    );
  if (state.status === "unavailable") return <PreviewNotNarrowed detail="pending" />;
  if (state.groups.length === 0 && !state.warning)
    return (
      <div className={motion.fade}>
        <EmptyState
          description={copyPt.inicioPendingNoneDetail}
          icon={<Inbox />}
          title={copyPt.inicioPendingNone}
        />
      </div>
    );
  return (
    <>
      <PendingWarning state={state} />
      <GroupList editing={editing} groups={state.groups} preferences={preferences} />
    </>
  );
}

/** Said where a preview cannot be applied by the server: nothing was loaded for it. */
export function PreviewNotNarrowed({ detail }: { detail: "pending" | "analytics" }): ReactElement {
  return (
    <div className={motion.fade}>
      <Alert role="note" variant="neutral">
        <AlertIcon>
          <Lock aria-hidden="true" />
        </AlertIcon>
        <AlertContent>
          <AlertTitle>{copyPt.inicioPreviewNotNarrowedTitle}</AlertTitle>
          <AlertDescription>
            {detail === "pending"
              ? copyPt.inicioPreviewPendingDetail
              : copyPt.inicioPreviewAnalyticsDetail}
          </AlertDescription>
        </AlertContent>
      </Alert>
    </div>
  );
}

function Summary({ state }: { state: PendingState }): ReactElement | null {
  if (state.status !== "ready" || state.warning || state.total === 0) return null;
  return <PendingSummary groups={state.groups} total={state.total} />;
}

type Arrangement = {
  preferences?: Pick<HomePreferences, "pendingOrder" | "pendingCollapsed"> | undefined;
  editing?: GroupEditing | null | undefined;
};

/** The side panel of a wide screen: a labelled region; Escape closes it and returns the focus. */
export function PendingAside({
  state,
  onClose,
  focusOnOpen,
  preferences,
  editing,
}: Arrangement & {
  state: PendingState;
  onClose: () => void;
  /** Opened from the button, the focus moves in; restored from elsewhere, it stays put. */
  focusOnOpen: boolean;
}): ReactElement {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focusOnOpen) close.current?.focus({ preventScroll: true });
  }, [focusOnOpen]);
  function escape(event: KeyboardEvent<HTMLElement>): void {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    onClose();
  }
  return (
    <aside
      aria-labelledby={TITLE_ID}
      className={cn(styles.panel, motion.slideIn)}
      id={PANEL_ID}
      onKeyDown={escape}
    >
      <div className={styles.panelHeader}>
        <h2 className={styles.panelTitle} id={TITLE_ID}>
          {copyPt.pendingItems}
        </h2>
        <Button
          aria-label={copyPt.inicioPendingClose}
          className="ml-auto"
          onClick={onClose}
          ref={close}
          size="icon-sm"
          variant="ghost"
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      <p className={styles.panelHint}>
        <Summary state={state} />
      </p>
      <div className={styles.panelBody}>
        <PendingContent editing={editing} preferences={preferences} state={state} />
      </div>
    </aside>
  );
}

/** The same content as a sheet on a narrow screen: a modal dialog with its own focus trap. */
export function PendingSheet({
  state,
  open,
  onOpenChange,
  returnFocus,
  preferences,
  editing,
}: Arrangement & {
  state: PendingState;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The Pendências button: the focus goes back to it when the sheet closes. */
  returnFocus: RefObject<HTMLButtonElement | null>;
}): ReactElement {
  return (
    <Sheet onOpenChange={onOpenChange} open={open}>
      <SheetPortal>
        <SheetBackdrop />
        <SheetContent
          closeLabel={copyPt.inicioPendingClose}
          finalFocus={returnFocus}
          id={PANEL_ID}
          size="sm"
        >
          <SheetHeader>
            <SheetTitle>{copyPt.pendingItems}</SheetTitle>
            <SheetDescription>
              <Summary state={state} />
            </SheetDescription>
          </SheetHeader>
          <SheetBody>
            <div className="py-3">
              <PendingContent editing={editing} preferences={preferences} state={state} />
            </div>
          </SheetBody>
        </SheetContent>
      </SheetPortal>
    </Sheet>
  );
}
