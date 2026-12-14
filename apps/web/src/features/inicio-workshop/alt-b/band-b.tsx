"use client";

import { cn } from "@lazuli/ui/lib/utils";
import { ChevronDown } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

import { pendingFor } from "../fixtures/pending";
import motion from "../motion.module.css";
import { PendingByArea, PendingSummaryText } from "../pending/pending-list";
import type { AltProps } from "../shell-parts";
import styles from "./alt-b.module.css";

/*
 * Alternative B's page frame: a header, the Pendências band under it (one line with the most urgent
 * lines as chips; opening it pushes the report down) and the content.
 */

const CHIPS = 3;

export function PendingBand({ state, set }: AltProps): ReactElement {
  const lines = pendingFor(state.profile);
  const urgent = lines.filter((line) => line.tone !== "calm").slice(0, CHIPS);
  return (
    <section aria-label="Pendências" className={styles.band}>
      <button
        aria-controls="pendencias-b"
        aria-expanded={state.pending}
        className={styles.bandBar}
        onClick={() => set({ pending: !state.pending })}
        type="button"
      >
        <PendingSummaryText lines={lines} />
        <span aria-hidden="true" className={cn(styles.bandChips, motion.stagger)}>
          {state.pending
            ? null
            : urgent.map((line) => (
                <span className={styles.chip} key={line.id}>
                  {line.label} <strong>{line.count}</strong>
                </span>
              ))}
        </span>
        <span className={styles.bandToggle}>
          {state.pending ? "Recolher" : "Ver todas"}
          <ChevronDown aria-hidden="true" className={cn("size-4", motion.chevron)} />
        </span>
      </button>
      <div className={motion.expand} data-open={state.pending} id="pendencias-b">
        <div>
          <div className={styles.bandBody} inert={!state.pending}>
            <PendingByArea lines={lines} />
          </div>
        </div>
      </div>
    </section>
  );
}

export function FrameB({
  title,
  context,
  actions,
  children,
  withPending = true,
  ...props
}: AltProps & {
  title: string;
  context?: string;
  actions?: ReactNode;
  children: ReactNode;
  withPending?: boolean;
}): ReactElement {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>{title}</h1>
        {context ? <span className={styles.context}>{context}</span> : null}
        {actions ? <div className={styles.headerEnd}>{actions}</div> : null}
      </header>
      {withPending ? <PendingBand {...props} /> : <div />}
      {children}
    </div>
  );
}
