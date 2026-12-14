"use client";

import copyPt from "../../../i18n/pt";
import { keepPreviousData } from "@tanstack/react-query";
import { Button } from "@lazuli/ui/components/button";
import { cn } from "@lazuli/ui/lib/utils";
import { ArrowLeft, ArrowRight, Maximize2, Minimize2, X } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

import { CatalogExportButton } from "../../../components/catalog-export-button";
import { trpc } from "~/lib/trpc";

import motion from "../../catalog-blocks/motion.module.css";
import { ReadError, ViewLoading } from "../../catalog-blocks/result-states";
import type { CatalogResult, Results } from "../../catalog-blocks/spec";
import { AnswerBody } from "../answer/answer-body";
import {
  periodLabel,
  pinnableById,
  usePinnedViewResults,
  viewExport,
  type PinPeriod,
} from "./pinnable";
import type { Pin } from "./preferences";
import styles from "./home.module.css";

/*
 * A pinned chart on the Início (issue #365): a view of the Analytics registry or an answer fixed
 * from the chat, in one frame whatever its source. The header says what it is and the period it
 * covers, with the spreadsheet at its end; the body is the answer body (`answer/answer-body.tsx`),
 * so a pinned chart reads exactly like the answer it came from. In personalization mode the frame
 * gains its controls: earlier, later, wider or narrower, remove.
 */

export type PinContext = {
  period: PinPeriod;
  today: string;
  currentYear: number;
  /** Laboratory scenarios hand their own results; the real page leaves this out. */
  scenario?: ((pin: Pin) => Results | undefined) | undefined;
};

export type PinEditing = {
  first: boolean;
  last: boolean;
  onMove: (delta: number) => void;
  onResize: () => void;
  onRemove: () => void;
};

function Frame({
  pin,
  title,
  meta,
  action,
  editing,
  busy,
  children,
}: {
  pin: Pin;
  title: string;
  /** Parts of the line under the title, each its own text so the English catalog matches it. */
  meta: readonly string[];
  action?: ReactNode;
  editing: PinEditing | null;
  busy: boolean;
  children: ReactNode;
}): ReactElement {
  const headingId = `pin-${pin.id.replaceAll(/[^a-z0-9-]/giu, "-")}`;
  return (
    <section
      aria-busy={busy}
      aria-labelledby={headingId}
      className={cn(styles.pin, pin.size === "wide" && styles.pinWide)}
      data-editing={editing !== null}
      data-flip-key={pin.id}
    >
      <header className={styles.pinHeader}>
        <div className={styles.pinHeading}>
          <h2 className={styles.pinTitle} id={headingId}>
            {title}
          </h2>
          <p className={styles.pinMeta}>
            <span className={motion.fade} key={meta.join("|")}>
              {meta.map((part, index) => (
                <span key={part}>
                  {index > 0 ? " · " : null}
                  {part}
                </span>
              ))}
            </span>
          </p>
        </div>
        {editing ? (
          <EditControls editing={editing} size={pin.size} title={title} />
        ) : (
          <span className={styles.pinAction}>{action}</span>
        )}
      </header>
      <div className={styles.pinBody} inert={editing !== null}>
        {children}
      </div>
    </section>
  );
}

function EditControls({
  editing,
  size,
  title,
}: {
  editing: PinEditing;
  size: Pin["size"];
  title: string;
}): ReactElement {
  return (
    <div aria-label={title} className={cn(styles.editControls, motion.fade)} role="group">
      <Button
        aria-label={copyPt.inicioMoveEarlier}
        disabled={editing.first}
        onClick={() => editing.onMove(-1)}
        size="icon-sm"
        variant="ghost"
      >
        <ArrowLeft aria-hidden="true" />
      </Button>
      <Button
        aria-label={copyPt.inicioMoveLater}
        disabled={editing.last}
        onClick={() => editing.onMove(1)}
        size="icon-sm"
        variant="ghost"
      >
        <ArrowRight aria-hidden="true" />
      </Button>
      <Button
        aria-label={size === "wide" ? copyPt.inicioMakeNarrow : copyPt.inicioMakeWide}
        onClick={editing.onResize}
        size="icon-sm"
        variant="ghost"
      >
        {size === "wide" ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
      </Button>
      <Button
        aria-label={copyPt.inicioRemovePin}
        onClick={editing.onRemove}
        size="icon-sm"
        variant="ghost"
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  );
}

type PinnedView = NonNullable<ReturnType<typeof pinnableById>>;
type ViewData = ReturnType<typeof usePinnedViewResults>;

function ViewPinBody({
  view,
  pin,
  scenario,
  data,
}: {
  view: PinnedView;
  pin: Extract<Pin, { kind: "view" }>;
  scenario: Results | undefined;
  data: ViewData;
}): ReactElement {
  const chart = pin.size === "wide" ? "md" : "sm";
  if (scenario)
    return (
      <AnswerBody
        blocks={view.blocks}
        chart={chart}
        emptyWhen={copyPt.analyticsThisSemester}
        keys={view.keys}
        label={view.title}
        results={scenario}
        tables="with-chart-hidden"
      />
    );
  if (data.state === "loading") return <ViewLoading chartHeight="sm" />;
  if (data.state === "failed") return <ReadError onRetry={data.retry} />;
  return (
    <AnswerBody
      blocks={view.blocks}
      chart={chart}
      emptyWhen={copyPt.analyticsThisSemester}
      keys={view.keys}
      label={view.title}
      onRetry={data.retry}
      results={data.results}
      tables="with-chart-hidden"
    />
  );
}

function ViewPin({
  pin,
  context,
  editing,
}: {
  pin: Extract<Pin, { kind: "view" }>;
  context: PinContext;
  editing: PinEditing | null;
}): ReactElement | null {
  const view = pinnableById(pin.view);
  const scenario = context.scenario?.(pin);
  // A scenario's pin reads nothing: an empty id runs no query.
  const data = usePinnedViewResults({
    id: scenario ? "" : pin.view,
    period: context.period,
    today: context.today,
  });
  if (!view) return null;
  const meta = [
    periodLabel(view, {
      semester: context.period.semester,
      year: context.period.year,
      currentYear: context.currentYear,
    }),
    view.caption,
  ];
  const request = scenario ? null : viewExport({ id: pin.view, ...context, data });
  return (
    <Frame
      action={request ? <CatalogExportButton header request={request} /> : null}
      busy={!scenario && data.state === "ready" && data.fetching}
      editing={editing}
      meta={meta}
      pin={pin}
      title={view.title}
    >
      <ViewPinBody data={data} pin={pin} scenario={scenario} view={view} />
    </Frame>
  );
}

type AnswerPinData = {
  failed: boolean;
  loading: boolean;
  busy: boolean;
  results: Record<string, CatalogResult>;
  retry: () => void;
};

function useAnswerPinData(
  pin: Extract<Pin, { kind: "answer" }>,
  scenario: Results | undefined,
): AnswerPinData {
  const queries = trpc.useQueries((client) =>
    scenario
      ? []
      : pin.reads.map((read) =>
          client.catalog.run(
            { key: read.key, input: read.input },
            { placeholderData: keepPreviousData },
          ),
        ),
  );
  const results: Record<string, CatalogResult> = scenario ? { ...scenario } : {};
  if (!scenario)
    for (const [index, read] of pin.reads.entries()) {
      const data = queries[index]?.data;
      if (data) results[read.id] = data;
    }
  return {
    failed: queries.some((query) => query.isError && query.data === undefined),
    loading: !scenario && queries.some((query) => query.data === undefined),
    busy: queries.some((query) => query.isFetching),
    results,
    retry: () => {
      for (const query of queries) void query.refetch();
    },
  };
}

function AnswerPin({
  pin,
  context,
  editing,
}: {
  pin: Extract<Pin, { kind: "answer" }>;
  context: PinContext;
  editing: PinEditing | null;
}): ReactElement {
  const data = useAnswerPinData(pin, context.scenario?.(pin));
  return (
    <Frame
      busy={data.busy}
      editing={editing}
      meta={[copyPt.inicioPinnedFromChat]}
      pin={pin}
      title={pin.title}
    >
      <AnswerPinBody data={data} pin={pin} />
    </Frame>
  );
}

function AnswerPinBody({
  pin,
  data,
}: {
  pin: Extract<Pin, { kind: "answer" }>;
  data: AnswerPinData;
}): ReactElement {
  if (data.failed) return <ReadError onRetry={data.retry} />;
  if (data.loading) return <ViewLoading chartHeight="sm" />;
  return (
    <AnswerBody
      blocks={pin.blocks}
      chart={pin.size === "wide" ? "md" : "sm"}
      emptyWhen={copyPt.chatQueryPeriod}
      label={pin.title}
      onRetry={data.retry}
      results={data.results}
      tables="with-chart-hidden"
    />
  );
}

export function PinnedCard({
  pin,
  context,
  editing,
}: {
  pin: Pin;
  context: PinContext;
  editing: PinEditing | null;
}): ReactElement | null {
  return pin.kind === "view" ? (
    <ViewPin context={context} editing={editing} pin={pin} />
  ) : (
    <AnswerPin context={context} editing={editing} pin={pin} />
  );
}
