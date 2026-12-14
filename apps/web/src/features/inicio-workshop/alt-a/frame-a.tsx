"use client";

import { Button } from "@lazuli/ui/components/button";
import { cn } from "@lazuli/ui/lib/utils";
import { ListTodo, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";

import { pendingFor, pendingSummary } from "../fixtures/pending";
import motion from "../motion.module.css";
import { PendingList, PendingSummaryText } from "../pending/pending-list";
import pendingStyles from "../pending/pending.module.css";
import type { AltProps } from "../shell-parts";
import styles from "./alt-a.module.css";

/* The frame of alternative A: header with the Pendências button, and the panel it opens. */

export function PendingButton({
  open,
  onToggle,
  profile,
}: {
  open: boolean;
  onToggle: () => void;
  profile: AltProps["state"]["profile"];
}): ReactElement {
  const lines = pendingFor(profile);
  const summary = pendingSummary(lines);
  return (
    <Button
      aria-controls="pendencias-a"
      aria-expanded={open}
      onClick={onToggle}
      size="sm"
      variant={open ? "secondary" : "ghost"}
    >
      <ListTodo aria-hidden="true" />
      Pendências
      {summary.urgent > 0 ? (
        <span aria-hidden="true" className={cn(pendingStyles.dot, motion.pulse)} />
      ) : null}
      <span className="tabular-nums text-muted-foreground">{summary.total}</span>
    </Button>
  );
}

export function PendingPanel({
  profile,
  onClose,
  focusOnOpen,
}: {
  profile: AltProps["state"]["profile"];
  onClose: () => void;
  focusOnOpen: boolean;
}): ReactElement {
  const lines = pendingFor(profile);
  const close = useRef<HTMLButtonElement>(null);
  // Opened from the button, the focus moves into the panel; opened by the URL, it stays put.
  useEffect(() => {
    if (focusOnOpen) close.current?.focus({ preventScroll: true });
  }, [focusOnOpen]);
  return (
    <aside
      aria-labelledby="pendencias-a-titulo"
      className={cn(styles.panel, motion.slideIn)}
      id="pendencias-a"
    >
      <div className={styles.panelHeader}>
        <h2 className={styles.panelTitle} id="pendencias-a-titulo">
          Pendências
        </h2>
        <Button
          aria-label="Fechar pendências"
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
        <PendingSummaryText compact lines={lines} />
      </p>
      <div className={styles.panelBody}>
        <PendingList lines={lines} />
      </div>
    </aside>
  );
}

export function FrameA({
  title,
  context,
  actions,
  state,
  set,
  children,
  withPending = true,
}: AltProps & {
  title: string;
  context?: string;
  actions?: ReactNode;
  children: ReactNode;
  withPending?: boolean;
}): ReactElement {
  const open = withPending && state.pending;
  const [toggled, setToggled] = useState(false);
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>{title}</h1>
        {context ? <span className={styles.context}>{context}</span> : null}
        <div className={styles.headerEnd}>
          {actions}
          {withPending ? (
            <PendingButton
              onToggle={() => {
                setToggled(true);
                set({ pending: !state.pending });
              }}
              open={state.pending}
              profile={state.profile}
            />
          ) : null}
        </div>
      </header>
      <div className={styles.body} data-pending={open}>
        <div className={styles.main}>{children}</div>
        {open ? (
          <PendingPanel
            focusOnOpen={toggled}
            onClose={() => set({ pending: false })}
            profile={state.profile}
          />
        ) : null}
      </div>
    </div>
  );
}
