"use client";

import { cn } from "@lazuli/ui/lib/utils";
import { ChevronDown } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

import { pendingFor } from "../fixtures/pending";
import motion from "../motion.module.css";
import { PendingList, PendingSummaryText } from "../pending/pending-list";
import type { AltProps } from "../shell-parts";
import styles from "./alt-c.module.css";

/* Alternative C's frame: a header, then the narrow pane and the wide desk side by side. */

export function PendingAccordion({ state, set }: AltProps): ReactElement {
  const lines = pendingFor(state.profile);
  return (
    <section aria-label="Pendências" className={styles.accordion}>
      <button
        aria-controls="pendencias-c"
        aria-expanded={state.pending}
        className={styles.accordionButton}
        onClick={() => set({ pending: !state.pending })}
        type="button"
      >
        <PendingSummaryText lines={lines} />
        <ChevronDown aria-hidden="true" className={cn("ml-auto size-4 shrink-0", motion.chevron)} />
      </button>
      <div className={motion.expand} data-open={state.pending} id="pendencias-c">
        <div>
          <div className={styles.accordionBody} inert={!state.pending}>
            <PendingList lines={lines} />
          </div>
        </div>
      </div>
    </section>
  );
}

export function FrameC({
  title,
  context,
  pane,
  desk,
}: {
  title: string;
  context?: string | undefined;
  pane: ReactNode;
  desk: ReactNode;
}): ReactElement {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>{title}</h1>
        {context ? <span className={styles.context}>{context}</span> : null}
      </header>
      <div className={styles.split}>
        <div className={cn(styles.pane, motion.enter)}>{pane}</div>
        <div className={styles.desk}>{desk}</div>
      </div>
    </div>
  );
}
