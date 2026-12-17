"use client";

import copyPt from "../../i18n/pt";
import {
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

/** `dashboard.pendingWork` as the panel draws it. */
export function usePendingState(today: string): PendingState {
  const query = trpc.dashboard.pendingWork.useQuery(undefined, {
    refetchInterval: REFRESH_MS,
  });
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
  children: ReactNode;
  pendingState: PendingState;
  preferences?: Pick<HomePreferences, "pendingOrder" | "pendingCollapsed"> | undefined;
  editing?: GroupEditing | null | undefined;
};

/** The panel's open state, whether the button opened it, and the button focus returns to. */
function usePanel(): {
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  fromButton: boolean;
  button: RefObject<HTMLButtonElement | null>;
  toggle: () => void;
  close: () => void;
} {
  const [open, setOpen] = useState(false);
  const [fromButton, setFromButton] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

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

export function InicioFrame({
  context,
  actions,
  children,
  pendingState,
  preferences,
  editing,
}: InicioFrameProps): ReactElement {
  const narrow = useNarrow();
  const panel = usePanel();

  return (
    <>
      <PageFrame
        actions={
          <>
            {actions}
            <PendingButton
              buttonRef={panel.button}
              onToggle={panel.toggle}
              open={panel.open}
              state={pendingState}
            />
          </>
        }
        aside={
          panel.open && !narrow ? (
            <PendingAside
              editing={editing}
              focusOnOpen={panel.fromButton}
              onClose={panel.close}
              preferences={preferences}
              state={pendingState}
            />
          ) : undefined
        }
        context={context}
        title={copyPt.home}
      >
        {children}
      </PageFrame>
      {narrow ? (
        <PendingSheet
          editing={editing}
          onOpenChange={panel.setOpen}
          open={panel.open}
          preferences={preferences}
          returnFocus={panel.button}
          state={pendingState}
        />
      ) : null}
    </>
  );
}
