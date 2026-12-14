"use client";

import { Tabs, TabsList, TabsTab } from "@lazuli/ui/components/tabs";
import { cn } from "@lazuli/ui/lib/utils";
import type { ReactElement } from "react";

import { useViewState, ViewBody, ViewHeader } from "../blocks/view-body";
import { MODULE_LABEL, viewsFor, type FixedView } from "../fixtures/views";
import { modulesFor, type Module } from "../model";
import motion from "../motion.module.css";
import { PeriodControl, PERSON, shownModule, TODAY_LABEL, type AltProps } from "../shell-parts";
import { FrameA } from "./frame-a";
import styles from "./alt-a.module.css";

/*
 * Alternative A without chat and on the Analytics page: the same header and Pendências panel, with
 * a grid of equal view cards. The grid re-flows when a profile has fewer views, so no hole is left.
 */

function ViewCard({ view, state }: { view: FixedView; state: AltProps["state"] }): ReactElement {
  const { state: viewState, retry } = useViewState(state.view);
  return (
    <section aria-label={view.title} className={styles.card}>
      <ViewHeader period={state.period} profile={state.profile} state={viewState} view={view} />
      <ViewBody
        layout={{ chart: "sm", stat: "sm", tables: false }}
        onRetry={retry}
        period={state.period}
        state={viewState}
        view={view}
      />
    </section>
  );
}

export function FixedA(props: AltProps): ReactElement {
  const views = viewsFor({ profile: props.state.profile, home: true });
  return (
    <FrameA {...props} context={`Olá, ${PERSON} · ${TODAY_LABEL}`} title="Início">
      <div className="min-h-0 overflow-y-auto">
        <div className={styles.toolbar}>
          <PeriodControl onChange={(period) => props.set({ period })} value={props.state.period} />
        </div>
        <div
          className={cn(styles.grid, motion.stagger)}
          key={`${props.state.profile}-${props.state.view}`}
        >
          {views.map((view) => (
            <ViewCard key={view.id} state={props.state} view={view} />
          ))}
        </div>
      </div>
    </FrameA>
  );
}

export function ModuleTabs({
  value,
  modules,
  onChange,
}: {
  value: Module;
  modules: Module[];
  onChange: (module: Module) => void;
}): ReactElement {
  return (
    <Tabs onValueChange={(next) => onChange(next as Module)} value={value} variant="underline">
      <TabsList aria-label="Módulo">
        {modules.map((module) => (
          <TabsTab key={module} value={module}>
            {MODULE_LABEL[module]}
          </TabsTab>
        ))}
      </TabsList>
    </Tabs>
  );
}

export function AnalyticsA(props: AltProps): ReactElement {
  const modules = modulesFor(props.state.profile);
  const module = shownModule(props.state);
  const views = viewsFor({ profile: props.state.profile, module });
  return (
    <FrameA {...props} title="Analytics" withPending={false}>
      <div className="min-h-0 overflow-y-auto">
        <div className={styles.toolbar}>
          <ModuleTabs
            modules={modules}
            onChange={(next) => props.set({ module: next })}
            value={module}
          />
          <span className="ml-auto">
            <PeriodControl
              onChange={(period) => props.set({ period })}
              value={props.state.period}
            />
          </span>
        </div>
        <div
          className={cn(styles.grid, motion.stagger)}
          key={`${module}-${props.state.profile}-${props.state.view}`}
        >
          {views.map((view) => (
            <ViewCard key={view.id} state={props.state} view={view} />
          ))}
        </div>
      </div>
    </FrameA>
  );
}
