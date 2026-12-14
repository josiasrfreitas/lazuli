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
import { ChevronDown, CircleAlert, Inbox, ListTodo, Lock, RefreshCw, X } from "lucide-react";
import Link from "next/link";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type RefObject,
} from "react";

import motion from "../catalog-blocks/motion.module.css";
import { useTweenedNumber } from "../catalog-blocks/use-motion";
import type { PendingRow } from "../admin-home/home-pending-rows";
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
  | { status: "ready"; groups: PanelGroup[]; total: number; attention: boolean };

export const PANEL_ID = "inicio-pendencias";
const TITLE_ID = "inicio-pendencias-titulo";

function Count({ value }: { value: number }): ReactElement {
  const shown = useTweenedNumber(value);
  return <>{Math.round(shown).toLocaleString("pt-BR")}</>;
}

/** The total beside the label: it glides to each new value; its slot never changes width. */
function CountSlot({ state }: { state: PendingState }): ReactElement {
  let content: ReactElement | string;
  if (state.status === "ready") content = <Count value={state.total} />;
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
        {ready ? formatMessage(copyPt.inicioPendingAnnounce, ready.total) : ""}
      </span>
    </span>
  );
}

function CaseLine({ row }: { row: PendingRow }): ReactElement {
  return (
    <li>
      <Link className={styles.caseLine} data-tone={row.tone} href={row.href}>
        <span className={styles.caseTitle}>{row.title}</span>
        <span className={styles.caseFact}>{row.amount ?? row.fact}</span>
        {row.detail ? <span className={styles.caseDetail}>{row.detail}</span> : null}
      </Link>
    </li>
  );
}

function GroupItem({ group }: { group: PanelGroup }): ReactElement {
  const [open, setOpen] = useState(false);
  const regionId = useId();
  const Icon = group.meta.icon;
  const more = group.count - group.rows.length;
  return (
    <li className={styles.group} data-tone={group.tone}>
      <button
        aria-controls={regionId}
        aria-expanded={open}
        className={styles.groupButton}
        onClick={() => setOpen((current) => !current)}
        type="button"
      >
        <Icon aria-hidden="true" className={styles.groupIcon} />
        <span className={styles.groupTitle}>{group.meta.title}</span>
        <span className={styles.groupCount}>
          <Count value={group.count} />
        </span>
        <ChevronDown aria-hidden="true" className={cn(styles.chevron, motion.chevron)} />
      </button>
      <div className={motion.expand} data-open={open} id={regionId} inert={!open}>
        <div>
          <ul aria-label={group.meta.title} className={styles.cases}>
            {group.rows.map((row) => (
              <CaseLine key={row.id} row={row} />
            ))}
          </ul>
          <Link className={styles.seeAll} href={group.meta.destination.href}>
            {/* Two text nodes, so each is a catalog string the English translation knows. */}
            <span>
              {group.hasMore && more > 0
                ? formatMessage(copyPt.inicioPendingMore, more.toLocaleString("pt-BR"))
                : copyPt.inicioPendingSeeAll}
            </span>{" "}
            <span>{group.meta.destination.label}</span>
          </Link>
        </div>
      </div>
    </li>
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

/** The panel's body in each state: loading, failed, refused to the preview, empty, ready. */
export function PendingContent({ state }: { state: PendingState }): ReactElement {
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
  if (state.groups.length === 0)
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
    <ul aria-label={copyPt.toDoGroups} className={cn(styles.groups, motion.stagger)}>
      {state.groups.map((group) => (
        <GroupItem group={group} key={group.meta.id} />
      ))}
    </ul>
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

function summary(state: PendingState): string | null {
  return state.status === "ready" && state.total > 0
    ? formatMessage(copyPt.inicioPendingTotal, state.total.toLocaleString("pt-BR"))
    : null;
}

/** The side panel of a wide screen: a labelled region; Escape closes it and returns the focus. */
export function PendingAside({
  state,
  onClose,
  focusOnOpen,
}: {
  state: PendingState;
  onClose: () => void;
  /** Opened from the button, the focus moves in; restored from elsewhere, it stays put. */
  focusOnOpen: boolean;
}): ReactElement {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focusOnOpen) close.current?.focus({ preventScroll: true });
  }, [focusOnOpen]);
  const text = summary(state);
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
        {text ? (
          <span className={motion.fade} key={text}>
            {text} ·{" "}
          </span>
        ) : null}
        {copyPt.inicioPendingHint}
      </p>
      <div className={styles.panelBody}>
        <PendingContent state={state} />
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
}: {
  state: PendingState;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The Pendências button: the focus goes back to it when the sheet closes. */
  returnFocus: RefObject<HTMLButtonElement | null>;
}): ReactElement {
  const text = summary(state);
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
              {text ? `${text} · ` : ""}
              {copyPt.inicioPendingHint}
            </SheetDescription>
          </SheetHeader>
          <SheetBody>
            <div className="py-3">
              <PendingContent state={state} />
            </div>
          </SheetBody>
        </SheetContent>
      </SheetPortal>
    </Sheet>
  );
}
