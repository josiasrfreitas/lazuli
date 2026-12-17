"use client";

import { cn } from "@lazuli/ui/lib/utils";
import { lazy, Suspense, useId, type ReactElement } from "react";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import motion from "../catalog-blocks/motion.module.css";
import answer from "../inicio/answer/answer.module.css";
import styles from "./assistant.module.css";
import { chartModel, MAX_POINTS, type ChartModel } from "./chart-model";
import { formatAmount } from "./columns";
import { tableNotice } from "./table-part";
import { Notice, ReadNotice } from "./part-frame";
import type { DataPart } from "./turn";
import { useResult } from "./use-result";

const AnswerChart = lazy(() =>
  import("../inicio/answer/answer-chart").then((module) => ({ default: module.AnswerChart })),
);

/** The height of a drawn chart, so nothing below moves when it arrives. */
function ChartWaiting(): ReactElement {
  return (
    <div
      aria-hidden="true"
      className={cn("h-58 rounded-md bg-muted", motion.shimmer)}
      data-part-waiting="chart"
    />
  );
}

/** What the chart leaves out, in words: categories past the limit, or a read that was cut. */
function chartNotice(model: ChartModel, cut: boolean): string | null {
  if (model.shown < model.total)
    return formatMessage(
      copyPt.assistantChartCut,
      model.shown.toLocaleString("pt-BR"),
      model.total.toLocaleString("pt-BR"),
    );
  return cut ? tableNotice({ total: model.total, cut }) : null;
}

function Drawn({
  model,
  title,
  cut,
}: {
  model: ChartModel;
  title: string;
  cut: boolean;
}): ReactElement {
  const hintId = useId();
  const notice = chartNotice(model, cut);
  if (model.total === 0) return <p className={styles.notice}>{copyPt.assistantEmpty}</p>;
  return (
    <>
      <div
        aria-describedby={hintId}
        aria-label={title}
        className={cn(styles.chart, motion.fade)}
        role="group"
      >
        <span className="sr-only" id={hintId}>
          {copyPt.assistantChartHint}
        </span>
        <Suspense fallback={<ChartWaiting />}>
          <AnswerChart
            block={model.block}
            columns={model.columns}
            format={formatAmount}
            fitNames={model.line}
            rows={model.rows}
          />
        </Suspense>
      </div>
      {notice ? <p className={styles.notice}>{notice}</p> : null}
    </>
  );
}

export function ChartPart({ part }: { part: Extract<DataPart, { type: "chart" }> }): ReactElement {
  const { window, failure, retry } = useResult({
    result: part.result,
    columns: [part.x, part.y],
    offset: 0,
    limit: MAX_POINTS,
  });
  const model = window ? chartModel(part, window) : null;
  if (failure)
    return <ReadNotice failure={failure} message={copyPt.assistantChartFailed} onRetry={retry} />;
  if (window && !model) return <Notice message={copyPt.assistantChartFailed} />;
  return (
    <section aria-label={part.title} className={answer.card}>
      <header className={answer.header}>
        <h3 className={answer.title}>{part.title}</h3>
        {model ? <p className={cn(answer.meta, motion.fade)}>{model.measure}</p> : null}
      </header>
      {window && model ? (
        <Drawn cut={window.cut} model={model} title={part.title} />
      ) : (
        <ChartWaiting />
      )}
    </section>
  );
}
