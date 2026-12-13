"use client";

import { cn } from "@lazuli/ui/lib/utils";
import type { ReactElement } from "react";

import { useViewState, ViewBody, ViewHeader } from "../blocks/view-body";
import { MODULE_LABEL, viewsFor, type FixedView } from "../fixtures/views";
import { MODULES, modulesFor, type Module } from "../model";
import motion from "../motion.module.css";
import { PeriodControl, PERSON, shownModule, TODAY_LABEL, type AltProps } from "../shell-parts";
import styles from "./alt-b.module.css";
import { FrameB } from "./band-b";

/*
 * Alternative B without chat: the report is organised by area, each area with a lead view (twice
 * the size) and smaller ones. An area a profile cannot see is not printed; the next one moves up.
 * On the Analytics page the modules are a column on the left and each view gets a full row.
 */

function ViewCard({
  view,
  state,
  lead,
}: {
  view: FixedView;
  state: AltProps["state"];
  lead: boolean;
}): ReactElement {
  const { state: viewState, retry } = useViewState(state.view);
  return (
    <section aria-label={view.title} className={cn(styles.card, lead && styles.lead)}>
      <ViewHeader period={state.period} profile={state.profile} state={viewState} view={view} />
      <ViewBody
        layout={{ chart: lead ? "lg" : "sm", stat: lead ? "lg" : "sm", tables: false }}
        onRetry={retry}
        period={state.period}
        state={viewState}
        view={view}
      />
    </section>
  );
}

/** Areas in the order a profile needs them: finance first for whoever sees it. */
function areasOf(views: readonly FixedView[]): Module[] {
  const order: Module[] = ["financeiro", "pedagogico", "comercial"];
  return order.filter((module) => views.some((view) => view.module === module));
}

export function FixedB(props: AltProps): ReactElement {
  const views = viewsFor({ profile: props.state.profile, home: true });
  return (
    <FrameB
      {...props}
      actions={
        <PeriodControl onChange={(period) => props.set({ period })} value={props.state.period} />
      }
      context={`Olá, ${PERSON} · ${TODAY_LABEL}`}
      title="Início"
    >
      <div className={styles.scroll}>
        <div
          className={cn(styles.report, "pb-8")}
          key={`${props.state.profile}-${props.state.view}`}
        >
          {areasOf(views).map((module) => (
            <section
              aria-labelledby={`area-${module}`}
              className={cn(styles.areaSection, motion.enter)}
              key={module}
            >
              <h2 className={styles.areaHeading} id={`area-${module}`}>
                {MODULE_LABEL[module]}
              </h2>
              <div className={cn(styles.areaGrid, motion.stagger)}>
                {views
                  .filter((view) => view.module === module)
                  .map((view, index) => (
                    <ViewCard key={view.id} lead={index === 0} state={props.state} view={view} />
                  ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </FrameB>
  );
}

function FullRow({ view, state }: { view: FixedView; state: AltProps["state"] }): ReactElement {
  const { state: viewState, retry } = useViewState(state.view);
  return (
    <section aria-label={view.title} className={styles.card}>
      <ViewHeader
        level="h2"
        period={state.period}
        profile={state.profile}
        state={viewState}
        view={view}
      />
      <ViewBody
        layout={{ chart: "md", stat: "md" }}
        onRetry={retry}
        period={state.period}
        state={viewState}
        view={view}
      />
    </section>
  );
}

export function AnalyticsB(props: AltProps): ReactElement {
  const modules = modulesFor(props.state.profile);
  const module = shownModule(props.state);
  const views = viewsFor({ profile: props.state.profile, module });
  return (
    <FrameB
      {...props}
      actions={
        <PeriodControl onChange={(period) => props.set({ period })} value={props.state.period} />
      }
      title="Analytics"
      withPending={false}
    >
      <div className={styles.analytics}>
        <nav aria-label="Módulos" className={styles.moduleNav}>
          {MODULES.filter((candidate) => modules.includes(candidate)).map((candidate) => (
            <button
              aria-current={candidate === module}
              className={styles.moduleLink}
              key={candidate}
              onClick={() => props.set({ module: candidate })}
              type="button"
            >
              {MODULE_LABEL[candidate]}
              <span className={styles.moduleCount}>
                {viewsFor({ profile: props.state.profile, module: candidate }).length} vistas
              </span>
            </button>
          ))}
        </nav>
        <div
          className={cn(styles.analyticsBody, motion.stagger)}
          key={`${module}-${props.state.profile}-${props.state.view}`}
        >
          {views.map((view) => (
            <FullRow key={view.id} state={props.state} view={view} />
          ))}
        </div>
      </div>
    </FrameB>
  );
}
