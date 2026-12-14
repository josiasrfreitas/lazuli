"use client";

import copyPt from "../../i18n/pt";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type ReactElement,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";

import { trpc } from "~/lib/trpc";

import type { HomePreferences } from "./home/preferences";
import { PageFrame } from "./page-frame";
import type { GroupEditing } from "./pending-groups";
import { failedGroupLabels, needsAttention, panelGroups, pendingTotal } from "./pending-model";
import { PendingAside, PendingButton, PendingSheet, type PendingState } from "./pending-panel";

/*
 * The frame both states of the Início share: the composition A header (title, context, actions,
 * then the Pendências button last) and the panel it opens. The panel's state lives here, beside
 * the page body, so opening or closing it never remounts the conversation.
 */

const REFRESH_MS = 60_000;
/** Below the `lg` breakpoint the panel would squeeze the page: it becomes a sheet. */
const NARROW = "(max-width: 1023px)";

function subscribeNarrow(change: () => void): () => void {
  const query = globalThis.matchMedia?.(NARROW);
  query?.addEventListener("change", change);
  return () => query?.removeEventListener("change", change);
}

function useNarrow(): boolean {
  return useSyncExternalStore(
    subscribeNarrow,
    () => globalThis.matchMedia?.(NARROW).matches ?? false,
    () => false,
  );
}

/** `dashboard.pendingWork` as the panel draws it; not requested when the preview cannot narrow it. */
export function usePendingState({
  enabled,
  today,
}: {
  enabled: boolean;
  today: string;
}): PendingState {
  const query = trpc.dashboard.pendingWork.useQuery(undefined, {
    enabled,
    refetchInterval: REFRESH_MS,
  });
  if (!enabled) return { status: "unavailable" };
  if (query.data === undefined)
    return query.isError
      ? { status: "error", retry: () => void query.refetch() }
      : { status: "loading" };
  const groups = panelGroups(query.data, today);
  const labels = failedGroupLabels(query.data);
  if (query.isError) labels.push(copyPt.pendingItems);
  const warning = labels.length > 0 ? { labels, retry: () => void query.refetch() } : undefined;
  return {
    status: "ready",
    warning,
    groups,
    total: pendingTotal(groups),
    attention: needsAttention(groups),
  };
}

type InicioFrameProps = {
  context: ReactNode;
  actions?: ReactNode;
  /** False while a profile preview cannot be applied to `dashboard.pendingWork` by the server. */
  pendingEnabled: boolean;
  today: string;
  children: ReactNode;
  /** Pendências from elsewhere (the laboratory's scenarios); read from the server otherwise. */
  pendingState?: PendingState | undefined;
  preferences?: Pick<HomePreferences, "pendingOrder" | "pendingCollapsed"> | undefined;
  editing?: GroupEditing | null | undefined;
  /** Whether the panel starts open on a wide screen. */
  pendingOpen?: boolean;
  /** Each new value opens the panel (a "see all" elsewhere on the page). */
  openRequest?: number;
  /** False where the page itself shows Pendências (no button, no panel). */
  withPending?: boolean;
};

/** The panel's open state, whether the button opened it, and the button focus returns to. */
function usePanel({
  pendingOpen = false,
  openRequest = 0,
}: {
  pendingOpen?: boolean | undefined;
  openRequest?: number | undefined;
}): {
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  fromButton: boolean;
  button: RefObject<HTMLButtonElement | null>;
  toggle: () => void;
  close: () => void;
} {
  const [open, setOpen] = useState(pendingOpen);
  const [fromButton, setFromButton] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (openRequest > 0) {
      setFromButton(true);
      setOpen(true);
    }
  }, [openRequest]);

  function close(): void {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }

  function toggle(): void {
    setFromButton(true);
    setOpen((current) => !current);
  }

  return { open, setOpen, fromButton, button, toggle, close };
}

/** The Pendências the frame shows: handed in, or read from the server where it may be. */
function useFrameState({
  pendingEnabled,
  pendingState,
  withPending,
  today,
}: Pick<InicioFrameProps, "pendingEnabled" | "pendingState" | "today"> & {
  withPending: boolean;
}): PendingState {
  const served = usePendingState({
    enabled: pendingEnabled && pendingState === undefined && withPending,
    today,
  });
  return pendingState ?? served;
}

export function InicioFrame({
  context,
  actions,
  pendingEnabled,
  today,
  children,
  pendingState,
  preferences,
  editing,
  pendingOpen,
  openRequest,
  withPending = true,
}: InicioFrameProps): ReactElement {
  const narrow = useNarrow();
  const panel = usePanel({ pendingOpen, openRequest });
  const state = useFrameState({ pendingEnabled, pendingState, withPending, today });
  const shownOpen = panel.open && withPending;

  return (
    <>
      <PageFrame
        actions={
          <>
            {actions}
            {withPending ? (
              <PendingButton
                buttonRef={panel.button}
                onToggle={panel.toggle}
                open={shownOpen}
                state={state}
              />
            ) : null}
          </>
        }
        aside={
          shownOpen && !narrow ? (
            <PendingAside
              editing={editing}
              focusOnOpen={panel.fromButton}
              onClose={panel.close}
              preferences={preferences}
              state={state}
            />
          ) : undefined
        }
        context={context}
        title={copyPt.home}
      >
        {children}
      </PageFrame>
      {narrow && withPending ? (
        <PendingSheet
          editing={editing}
          onOpenChange={panel.setOpen}
          open={panel.open}
          preferences={preferences}
          returnFocus={panel.button}
          state={state}
        />
      ) : null}
    </>
  );
}
