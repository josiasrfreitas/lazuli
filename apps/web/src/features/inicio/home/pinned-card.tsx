"use client";

import copyPt from "../../../i18n/pt";
import { keepPreviousData } from "@tanstack/react-query";
import { Button } from "@lazuli/ui/components/button";
import { cn } from "@lazuli/ui/lib/utils";
import { ArrowLeft, ArrowRight, Maximize2, Minimize2, X } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

import type { Period } from "../../pedagogical-analytics/model";
import { AnalyticsCard } from "../../analytics/registry";
import { cardMeta, type AnalyticsCardMeta } from "../../analytics/card-catalog";
import { trpc } from "~/lib/trpc";

import motion from "../../catalog-blocks/motion.module.css";
import { ReadError, ViewLoading } from "../../catalog-blocks/result-states";
import type { CatalogResult, Results } from "../../catalog-blocks/spec";
import { AnswerBody } from "../answer/answer-body";
import type { PinPeriod } from "./pinnable";
import type { Pin } from "./preferences";
import styles from "./home.module.css";

export type PinContext = {
  period: PinPeriod;
  today: string;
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
  resizable = true,
  editing,
  size,
  title,
}: {
  editing: PinEditing;
  size: Pin["size"];
  resizable?: boolean;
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
      {resizable ? (
        <Button
          aria-label={size === "wide" ? copyPt.inicioMakeNarrow : copyPt.inicioMakeWide}
          onClick={editing.onResize}
          size="icon-sm"
          variant="ghost"
        >
          {size === "wide" ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
        </Button>
      ) : null}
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

function useSemester(selected: string | null, enabled: boolean): Period | null {
  const periods = trpc.dashboard.pedagogicalPeriods.useQuery(undefined, {
    enabled: enabled && selected !== null,
  });
  return periods.data?.periods.find((term) => term.period === selected) ?? null;
}

function pinSize(pin: Pin, card: AnalyticsCardMeta): Pin["size"] {
  return card.sizes.includes(pin.size) ? pin.size : card.defaultSize;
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
  const card = cardMeta(pin.view);
  const scenario = context.scenario?.(pin);
  const semester = useSemester(context.period.semester, !scenario && card?.follows === "semester");
  if (!card) return null;
  if (scenario && card.module === "financeiro") {
    return (
      <Frame busy={false} editing={editing} meta={[card.description]} pin={pin} title={card.title}>
        <AnswerBody
          blocks={
            card.id === "financeiro.parcelas"
              ? [
                  {
                    type: "table",
                    result: "parcelas",
                    columns: ["pagador", "beneficiarios", "vencimento", "dias_atraso", "saldo"],
                  },
                ]
              : [
                  {
                    type: "chart",
                    result: "faixas",
                    category: "faixa",
                    series: [{ column: "saldo", mark: "bar", label: copyPt.overdueBalance }],
                  },
                ]
          }
          results={scenario}
          label={card.title}
          emptyWhen={copyPt.chatQueryPeriod}
        />
      </Frame>
    );
  }
  const size = pinSize(pin, card);
  return (
    <section
      aria-label={card.title}
      data-flip-key={pin.id}
      className={cn("grid min-w-0 content-start gap-2", size === "wide" && styles.pinWide)}
    >
      {editing ? (
        <EditControls
          editing={editing}
          title={card.title}
          size={size}
          resizable={card.sizes.length > 1}
        />
      ) : null}
      <div inert={editing !== null}>
        <AnalyticsCard
          id={card.id}
          size={size}
          period={{
            semester,
            year: context.period.year,
            today: context.today,
            demo: Boolean(scenario),
          }}
        />
      </div>
    </section>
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
