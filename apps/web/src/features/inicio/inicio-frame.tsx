"use client";

import copyPt from "../../i18n/pt";
import { useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode } from "react";

import { trpc } from "~/lib/trpc";

import { PageFrameA } from "../analytics/frame";
import { needsAttention, panelGroups, pendingTotal } from "./pending-model";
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
function usePendingState({ enabled, today }: { enabled: boolean; today: string }): PendingState {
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
  return {
    status: "ready",
    groups,
    total: pendingTotal(groups),
    attention: needsAttention(groups),
  };
}

export function InicioFrame({
  context,
  actions,
  pendingEnabled,
  today,
  children,
}: {
  context: ReactNode;
  actions?: ReactNode;
  /** False while a profile preview cannot be applied to `dashboard.pendingWork` by the server. */
  pendingEnabled: boolean;
  today: string;
  children: ReactNode;
}): ReactElement {
  const narrow = useNarrow();
  const [open, setOpen] = useState(false);
  const [fromButton, setFromButton] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const state = usePendingState({ enabled: pendingEnabled, today });

  function close(): void {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }

  return (
    <>
      <PageFrameA
        actions={
          <>
            {actions}
            <PendingButton
              buttonRef={button}
              onToggle={() => {
                setFromButton(true);
                setOpen((current) => !current);
              }}
              open={open}
              state={state}
            />
          </>
        }
        aside={
          open && !narrow ? (
            <PendingAside focusOnOpen={fromButton} onClose={close} state={state} />
          ) : undefined
        }
        context={context}
        title={copyPt.home}
      >
        {children}
      </PageFrameA>
      {narrow ? (
        <PendingSheet onOpenChange={setOpen} open={open} returnFocus={button} state={state} />
      ) : null}
    </>
  );
}
