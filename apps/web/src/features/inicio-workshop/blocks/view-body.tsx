"use client";

import { Badge } from "@lazuli/ui/components/badge";
import { cn } from "@lazuli/ui/lib/utils";
import { useEffect, useState, type ReactElement, type ReactNode } from "react";

import { PERIOD_LABEL, viewResults, type FixedView } from "../fixtures/views";
import type { Period, Profile, ViewState } from "../model";
import { RenderBlocks, type BlockLayout } from "./render-blocks";
import { ViewEmpty, ViewError, ViewLoading } from "./result-states";
import { SpreadsheetAction } from "./spreadsheet-action";

/*
 * A fixed view: its header (title, what is counted, the spreadsheet action) and a body in one of
 * four states. Retrying an error walks through loading back to the content.
 */

const RETRY_MS = 900;

/** The state shown: the scenario's, until a retry moves it through loading to ready. */
export function useViewState(scenario: ViewState): { state: ViewState; retry: () => void } {
  const [override, setOverride] = useState<ViewState | null>(null);
  useEffect(() => setOverride(null), [scenario]);
  useEffect(() => {
    if (override !== "carregando") return;
    const timeout = globalThis.setTimeout(() => setOverride("pronto"), RETRY_MS);
    return () => globalThis.clearTimeout(timeout);
  }, [override]);
  return { state: override ?? scenario, retry: () => setOverride("carregando") };
}

export function ViewBody({
  view,
  period,
  state,
  layout,
  onRetry,
  byTeacher = false,
}: {
  view: FixedView;
  period: Period;
  state: ViewState;
  layout?: BlockLayout;
  onRetry: () => void;
  byTeacher?: boolean;
}): ReactElement {
  if (state === "carregando") return <ViewLoading chartHeight={layout?.chart} />;
  if (state === "erro") return <ViewError onRetry={onRetry} />;
  if (state === "vazio")
    return <ViewEmpty period={view.periodic ? PERIOD_LABEL[period] : "o período"} />;
  return (
    <RenderBlocks
      blocks={view.blocks}
      layout={layout}
      results={viewResults({ view, period, byTeacher })}
    />
  );
}

export function ViewHeader({
  view,
  profile,
  period,
  state,
  actions,
  level = "h3",
}: {
  view: FixedView;
  profile: Profile;
  period: Period;
  state: ViewState;
  actions?: ReactNode;
  level?: "h2" | "h3";
}): ReactElement {
  const Heading = level;
  return (
    <header className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-1">
      <div className="grid min-w-0 flex-1 gap-0.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Heading
            className={cn(
              "font-semibold text-heading",
              level === "h2" ? "text-(length:--lz-text-panel-title)" : "text-control",
            )}
          >
            {view.title}
          </Heading>
          {profile === "dev" ? <Badge>{view.code}</Badge> : null}
        </div>
        <p className="text-caption text-muted-foreground">
          {view.periodic ? `${PERIOD_LABEL[period]} · ` : ""}
          {view.caption}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {actions}
        {state === "pronto" ? <SpreadsheetAction compact title={view.title} /> : null}
      </div>
    </header>
  );
}
