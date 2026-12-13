"use client";

import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui/components/segmented-control";
import { cn } from "@lazuli/ui/lib/utils";
import { useState, type ReactElement, type ReactNode } from "react";

import { useViewState, ViewBody, ViewHeader } from "../blocks/view-body";
import { headline, MODULE_LABEL, viewsFor, type FixedView } from "../fixtures/views";
import { modulesFor, type Module } from "../model";
import motion from "../motion.module.css";
import { PeriodControl, PERSON, shownModule, TODAY_LABEL, type AltProps } from "../shell-parts";
import styles from "./alt-c.module.css";
import { FrameC, PendingAccordion } from "./frame-c";

/*
 * Alternative C without chat and on the Analytics page: the column lists the views with their main
 * number; the selected one fills the desk with its chart and table. On a narrow screen the selected
 * view opens under its line instead.
 */

function SelectedView({
  view,
  state,
}: {
  view: FixedView;
  state: AltProps["state"];
}): ReactElement {
  const { state: viewState, retry } = useViewState(state.view);
  return (
    <section aria-label={view.title} className={cn(styles.deskCard, motion.enter)} key={view.id}>
      <ViewHeader
        level="h2"
        period={state.period}
        profile={state.profile}
        state={viewState}
        view={view}
      />
      <ViewBody
        layout={{ chart: "lg", stat: "lg" }}
        onRetry={retry}
        period={state.period}
        state={viewState}
        view={view}
      />
    </section>
  );
}

function ViewList({
  views,
  state,
  selected,
  onSelect,
}: {
  views: FixedView[];
  state: AltProps["state"];
  selected: FixedView | undefined;
  onSelect: (id: string) => void;
}): ReactElement {
  return (
    <ul aria-label="Vistas" className={cn(styles.viewList, motion.stagger)}>
      {views.map((view) => {
        const main = state.view === "pronto" ? headline({ view, period: state.period }) : null;
        const current = selected?.id === view.id;
        return (
          <li key={view.id}>
            <button
              aria-current={current}
              className={styles.viewItem}
              onClick={() => onSelect(view.id)}
              type="button"
            >
              <span className={styles.viewName}>{view.title}</span>
              {main ? <span className={styles.viewValue}>{main.text}</span> : null}
              <span className={styles.viewLabel}>{main?.label ?? view.caption}</span>
            </button>
            {current ? (
              <div className={cn(styles.mobileOnly, "pt-2")}>
                <SelectedView state={state} view={view} />
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function ListAndDesk({
  props,
  views,
  title,
  context,
  controls,
  withPending = true,
}: {
  withPending?: boolean;
  props: AltProps;
  views: FixedView[];
  title: string;
  context?: string;
  controls?: ReactNode;
}): ReactElement {
  const [chosen, setChosen] = useState<string | null>(null);
  const selected = views.find((view) => view.id === chosen) ?? views[0];
  const pane = (
    <>
      <div className={styles.paneHead}>
        <h2 className={styles.paneTitle}>Vistas</h2>
      </div>
      {controls ? <div className={styles.controls}>{controls}</div> : null}
      {withPending ? <PendingAccordion {...props} /> : null}
      <div className={styles.paneScroll} key={`${props.state.profile}-${props.state.module}`}>
        <ViewList onSelect={setChosen} selected={selected} state={props.state} views={views} />
      </div>
    </>
  );
  const desk = selected ? (
    <SelectedView key={`${selected.id}-${props.state.view}`} state={props.state} view={selected} />
  ) : null;
  return (
    <FrameC
      context={context}
      desk={<div className={styles.deskInner}>{desk}</div>}
      pane={pane}
      title={title}
    />
  );
}

export function FixedC(props: AltProps): ReactElement {
  return (
    <ListAndDesk
      context={`Olá, ${PERSON} · ${TODAY_LABEL}`}
      controls={
        <PeriodControl onChange={(period) => props.set({ period })} value={props.state.period} />
      }
      props={props}
      title="Início"
      views={viewsFor({ profile: props.state.profile, home: true })}
    />
  );
}

export function AnalyticsC(props: AltProps): ReactElement {
  const modules = modulesFor(props.state.profile);
  const module = shownModule(props.state);
  const controls = (
    <>
      <SegmentedControl
        aria-label="Módulo"
        onValueChange={(next) => {
          if (next !== null) props.set({ module: next as Module });
        }}
        value={module}
      >
        {modules.map((candidate) => (
          <SegmentedControlItem key={candidate} value={candidate}>
            {MODULE_LABEL[candidate]}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <PeriodControl onChange={(period) => props.set({ period })} value={props.state.period} />
    </>
  );
  return (
    <ListAndDesk
      controls={controls}
      key={module}
      withPending={false}
      props={props}
      title="Analytics"
      views={viewsFor({ profile: props.state.profile, module })}
    />
  );
}
