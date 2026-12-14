"use client";

import { cn } from "@lazuli/ui/lib/utils";
import type { ReactElement, ReactNode } from "react";

import motion from "../catalog-blocks/motion.module.css";
import { RenderBlocks } from "../catalog-blocks/render-blocks";
import { ReadError, ResultRefusal, ViewEmpty, ViewLoading } from "../catalog-blocks/result-states";
import { allEmpty, type Results } from "../catalog-blocks/spec";
import styles from "./analytics.module.css";
import type { ViewResults } from "./use-view-results";
import type { AnalyticsView } from "./views";

/*
 * A view card of composition A: title, what is counted and the period it covers, then its blocks
 * in one of five states: loading, failed (with retry), empty for the period, refused or invalid
 * (the typed result, in place), and ready. `actions` holds the header's actions; the spreadsheet
 * action plugs in there (see `spreadsheet-seam.tsx`).
 */

export function ViewCardFrame({
  view,
  periodLabel,
  busy = false,
  actions,
  children,
}: {
  view: AnalyticsView;
  periodLabel: string;
  busy?: boolean;
  actions?: ReactNode;
  children: ReactNode;
}): ReactElement {
  const headingId = `vista-${view.id}`;
  return (
    <section
      aria-busy={busy}
      aria-labelledby={headingId}
      className={cn(
        styles.card,
        view.size === "wide" && styles.wide,
        view.size === "full" && styles.full,
      )}
      data-busy={busy}
    >
      <header className="flex min-w-0 items-start gap-3">
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h2 className="text-control font-semibold text-heading" id={headingId}>
            {view.title}
          </h2>
          <p className="text-caption text-muted-foreground">
            <span className={motion.fade} key={periodLabel}>
              {periodLabel}
            </span>
            {" · "}
            {view.caption}
          </p>
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

/** Every read refused or invalid the same way: one card says so instead of one per block. */
function singleRefusal(results: Results): ReactElement | null {
  const values = Object.values(results);
  const first = values[0];
  if (first === undefined || first.status === "ok") return null;
  if (!values.every((result) => result.status === first.status)) return null;
  return <ResultRefusal result={first} />;
}

export function ViewCardBody({
  view,
  data,
  emptyWhen,
}: {
  view: AnalyticsView;
  data: ViewResults;
  /** The period with its preposition, for the empty state ("no semestre 2026.2", "hoje"). */
  emptyWhen: string;
}): ReactElement {
  if (data.state === "loading") return <ViewLoading chartHeight={view.chart ?? "sm"} />;
  if (data.state === "failed") return <ReadError onRetry={data.retry} />;
  const refusal = singleRefusal(data.results);
  if (refusal !== null && Object.values(data.results)[0]?.status !== "error") return refusal;
  if (refusal !== null) return <ReadError onRetry={data.retry} />;
  const keys = Object.fromEntries(
    Object.entries(view.reads).map(([id, read]) => [id, read.keys ?? []]),
  );
  if (allEmpty(data.results, keys)) return <ViewEmpty when={emptyWhen} />;
  return (
    <RenderBlocks
      blocks={view.blocks}
      layout={{ chart: view.chart ?? "sm", stat: "sm" }}
      onRetry={data.retry}
      results={data.results}
    />
  );
}
