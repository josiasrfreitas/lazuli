"use client";

import copyPt from "../../i18n/pt";
import { Button, EmptyState } from "@lazuli/ui";
import { Tabs, TabsList, TabsTab } from "@lazuli/ui/components/tabs";
import { cn } from "@lazuli/ui/lib/utils";
import { Check, LayoutGrid } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState, type ReactElement } from "react";

import { useStaffAccess } from "~/lib/staff-access-context";

import motion from "../catalog-blocks/motion.module.css";
import styles from "./hub.module.css";
import { analyticsCardsFor } from "./card-catalog";
import { ModuleBody, type FinanceInitial } from "./module-body";
import {
  analyticsHref,
  MODULE_LABEL,
  MODULE_TITLE,
  modulesFor,
  shownModule,
  type AnalyticsModule,
} from "./modules";
import { useAnalyticsPreferences } from "./use-preferences";

/*
 * The single Analytics page (issue #365): a module switch over the existing analytics of each
 * module, complete. Above each module's detailed analysis sits a board of cards the person may
 * personalise (`card-board.tsx`). The module is addressed by `?modulo=` and remembered per
 * person; each module keeps its own parameters (`secao`, `periodo`, `ano`, `demo`).
 *
 * The modules a profile may open come from `modules.ts`, derived from the capabilities the API
 * enforces, so the page never offers a module or card whose reads the server would refuse.
 */

type HubProps = {
  personId: string;
  /** Today in America/Sao_Paulo, `YYYY-MM-DD`, from the server. */
  today: string;
  initialFinance?: FinanceInitial;
};

export function AnalyticsPage(props: HubProps): ReactElement {
  return <AnalyticsHub {...props} heading="page" />;
}

/**
 * The single Analytics without the page's title: the module switch and the module's analytics.
 * The Início without chat shows it inside its own frame, beside Pendências.
 */
export function AnalyticsWorkspace({
  personId,
  today,
}: {
  personId: string;
  /** Today in America/Sao_Paulo, `YYYY-MM-DD`, from the server. */
  today: string;
}): ReactElement {
  return <AnalyticsHub personId={personId} today={today} heading="none" />;
}

function ModuleSwitch({
  modules,
  value,
  onChange,
}: {
  modules: readonly AnalyticsModule[];
  value: AnalyticsModule;
  onChange: (module: AnalyticsModule) => void;
}): ReactElement {
  if (modules.length === 1) return <h2 className={styles.single}>{MODULE_LABEL[value]}</h2>;
  return (
    <Tabs
      className={styles.switch}
      onValueChange={(next) => onChange(next as AnalyticsModule)}
      value={value}
      variant="underline"
    >
      <TabsList aria-label={copyPt.analyticsModule}>
        {modules.map((module) => (
          <TabsTab key={module} value={module} title={MODULE_TITLE[module]}>
            {MODULE_LABEL[module]}
          </TabsTab>
        ))}
      </TabsList>
    </Tabs>
  );
}

function AnalyticsHub({
  personId,
  today,
  initialFinance,
  heading,
}: HubProps & { heading: "page" | "none" }): ReactElement {
  const { role } = useStaffAccess();
  const search = useSearchParams();
  const [preferences, update] = useAnalyticsPreferences(personId);
  const [editing, setEditing] = useState(false);
  const offered = role === null ? [] : modulesFor(role);
  const requested = search.get("modulo");
  // Wait one tick for the stored layout, so cards are not fetched twice or rearranged on arrival.
  const module =
    preferences === null
      ? undefined
      : shownModule({ requested, remembered: preferences.module, offered });
  const personalisable =
    role !== null && module !== undefined && module !== null
      ? analyticsCardsFor(role, module).length > 0
      : false;

  function change(next: AnalyticsModule): void {
    if (next === module) return;
    setEditing(false);
    update((current) => ({ ...current, module: next }));
    globalThis.history.pushState(null, "", analyticsHref(next));
  }

  return (
    <div className={styles.hub} data-heading={heading}>
      <header className={cn(styles.header, motion.enter)}>
        {heading === "page" && <h1 className={styles.title}>{copyPt.analytics}</h1>}
        {module ? <ModuleSwitch modules={offered} onChange={change} value={module} /> : null}
        {personalisable && (
          <Button
            aria-pressed={editing}
            className={styles.personalise}
            onClick={() => setEditing(!editing)}
            size="sm"
            variant={editing ? "secondary" : "ghost"}
          >
            {editing ? <Check aria-hidden="true" /> : <LayoutGrid aria-hidden="true" />}
            {editing ? copyPt.analyticsDoneCustomizing : copyPt.analyticsCustomize}
          </Button>
        )}
      </header>
      {module === null && (
        <EmptyState
          description={copyPt.analyticsNoAccess}
          title={copyPt.analyticsNoAnalyticsToDisplay}
        />
      )}
      {module === undefined && <div aria-busy="true" className={styles.pending} />}
      {module && role && (
        <div className={cn(styles.module, motion.enter)} key={module}>
          <ModuleBody
            editing={editing}
            initialFinance={initialFinance}
            layout={preferences?.layouts[module] ?? undefined}
            module={module}
            onLayout={(layout) =>
              update((current) => ({
                ...current,
                layouts: { ...current.layouts, [module]: layout },
              }))
            }
            onStopEditing={() => setEditing(false)}
            role={role}
            today={today}
          />
        </div>
      )}
    </div>
  );
}
