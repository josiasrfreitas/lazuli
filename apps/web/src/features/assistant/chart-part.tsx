"use client";

import { cn } from "@lazuli/ui/lib/utils";
import { lazy, startTransition, Suspense, useId, useState, type ReactElement } from "react";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import motion from "../catalog-blocks/motion.module.css";
import answer from "../inicio/answer/answer.module.css";
import styles from "./assistant.module.css";
import { isRound, isTimeline, LYING_DOWN, type ChartForm, type ChartRequest } from "./chart-form";
import {
  chartColumns,
  chartModel,
  chartRowLimit,
  MAX_POINTS,
  type ChartModel,
} from "./chart-model";
import { formatAmount } from "./columns";
import { FormSelect } from "./form-select";
import { tableNotice } from "./table-part";
import type { Span } from "./table-view";
import { Notice, ReadNotice } from "./part-frame";
import { useResult } from "./use-result";

const AnswerChart = lazy(() =>
  import("../inicio/answer/answer-chart").then((module) => ({ default: module.AnswerChart })),
);

const PartsChart = lazy(() =>
  import("./parts-chart").then((module) => ({ default: module.PartsChart })),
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

function Plot({ model, title }: { model: ChartModel; title: string }): ReactElement {
  const { form } = model;
  if (isRound(form)) return <PartsChart model={model} title={title} />;
  return (
    <AnswerChart
      block={model.block}
      columns={model.columns}
      fitNames={isTimeline(form)}
      format={formatAmount}
      look={{
        colors: model.colors,
        lying: form === "stacked" ? undefined : form === LYING_DOWN,
      }}
      rows={model.rows}
    />
  );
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
          {/* Another form is another drawing: it fades in and draws itself from the start. */}
          <div className={motion.enter} key={model.form}>
            <Plot model={model} title={title} />
          </div>
        </Suspense>
      </div>
      {notice ? <p className={styles.notice}>{notice}</p> : null}
    </>
  );
}

/** Beside the title: what is measured, and the other forms it can take. */
function About({
  model,
  onForm,
}: {
  model: ChartModel;
  onForm: (form: ChartForm) => void;
}): ReactElement {
  return (
    <>
      {model.measure ? <p className={cn(answer.meta, motion.fade)}>{model.measure}</p> : null}
      {model.total > 0 && model.forms.length > 1 ? (
        <div className={cn(styles.form, motion.fade)}>
          <FormSelect forms={model.forms} onChange={onForm} value={model.form} />
        </div>
      ) : null}
    </>
  );
}

/** Past this many points a chart takes the whole column. */
const FEW_POINTS = 8;

/** A ring reads best small, and a few bars spread over a wide card are far from one another. */
function spanOf(model: ChartModel | null): Span {
  if (model && isRound(model.form)) return "narrow";
  return model && model.rows.length > FEW_POINTS ? "column" : "medium";
}

export function ChartPart({ part }: { part: ChartRequest }): ReactElement {
  const [chosen, setChosen] = useState<ChartForm | null>(null);
  const { window, failure, retry } = useResult(
    { result: part.result, columns: chartColumns(part), offset: 0, limit: MAX_POINTS },
    chartRowLimit(part),
  );
  const model = window ? chartModel(part, { window, chosen }) : null;
  // The drawing on screen stays until the next one is ready, so a switch never shows the skeleton.
  const choose = (form: ChartForm): void => startTransition(() => setChosen(form));
  if (failure)
    return <ReadNotice failure={failure} message={copyPt.assistantChartFailed} onRetry={retry} />;
  if (window && !model) return <Notice message={copyPt.assistantChartFailed} />;
  return (
    <section
      aria-label={part.title}
      className={cn(answer.card, styles.card)}
      data-span={spanOf(model)}
    >
      <header className={answer.header}>
        <h3 className={answer.title}>{part.title}</h3>
        {model ? <About model={model} onForm={choose} /> : null}
      </header>
      {window && model ? (
        <Drawn cut={window.cut} model={model} title={part.title} />
      ) : (
        <ChartWaiting />
      )}
    </section>
  );
}
