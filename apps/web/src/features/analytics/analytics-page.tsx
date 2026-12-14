"use client";

import copyPt from "../../i18n/pt";
import { Button, EmptyState } from "@lazuli/ui";
import { Tabs, TabsList, TabsTab } from "@lazuli/ui/components/tabs";
import { cn } from "@lazuli/ui/lib/utils";
import { Check, LayoutGrid } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactElement } from "react";

import type { StaffRole } from "@lazuli/auth/roles";

import { useStaffAccess } from "~/lib/staff-access-context";

import motion from "../catalog-blocks/motion.module.css";
import styles from "./hub.module.css";
import { analyticsCardsFor } from "./card-catalog";
import { ModuleBody, type FinanceInitial } from "./module-body";
import {
  MODULE_LABEL,
  MODULE_TITLE,
  modulesFor,
  shownModule,
  type AnalyticsModule,
} from "./modules";
import type { AnalyticsPreferences } from "./layout";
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

/** The parameters each module keeps in the address; they belong to the module being left. */
const MODULE_PARAMS = ["secao", "periodo", "ano", "demo"];

/**
 * The current address showing `module`: same path and the page's own parameters (the Analytics
 * page, or the Início that holds the workspace), without those of the module left.
 */
function moduleAddress(module: AnalyticsModule): URL {
  const url = new URL(globalThis.location.href);
  for (const key of MODULE_PARAMS) url.searchParams.delete(key);
  url.searchParams.set("modulo", module);
  return url;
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
    <div className={styles.switch}>
      <Tabs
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
    </div>
  );
}

function PersonaliseButton({
  editing,
  onToggle,
}: {
  editing: boolean;
  onToggle: () => void;
}): ReactElement {
  return (
    <div className={styles.personalise}>
      <Button
        aria-pressed={editing}
        onClick={onToggle}
        size="sm"
        variant={editing ? "secondary" : "ghost"}
      >
        {editing ? <Check aria-hidden="true" /> : <LayoutGrid aria-hidden="true" />}
        {editing ? copyPt.analyticsDoneCustomizing : copyPt.analyticsCustomize}
      </Button>
    </div>
  );
}

/**
 * The module shown and the person's preferences. `module` is undefined for one tick while the
 * stored layout is read, so cards are not fetched twice or rearranged on arrival; null when the
 * profile may open no module.
 */
function useHubModule(personId: string): {
  role: StaffRole | null;
  offered: AnalyticsModule[];
  module: AnalyticsModule | null | undefined;
  preferences: AnalyticsPreferences | null;
  update: (change: (current: AnalyticsPreferences) => AnalyticsPreferences) => void;
} {
  const { role } = useStaffAccess();
  const search = useSearchParams();
  const [preferences, update] = useAnalyticsPreferences(personId);
  const offered = role === null ? [] : modulesFor(role);
  const requested = search.get("modulo");
  const module =
    preferences === null
      ? undefined
      : shownModule({ requested, remembered: preferences.module, offered });

  // The module shown, whether chosen here or opened by address, is the one remembered; an
  // address naming a module this profile cannot open is corrected to the one shown.
  useEffect(() => {
    if (!module || !preferences) return;
    if (preferences.module !== module) update((current) => ({ ...current, module }));
    if (requested && requested !== module)
      globalThis.history.replaceState(null, "", moduleAddress(module));
  }, [module, preferences, update, requested]);

  return { role, offered, module, preferences, update };
}

type Hub = ReturnType<typeof useHubModule>;

/** The module's analytics; a sentence when no module is offered; a reserved space while reading. */
function HubBody({
  module,
  role,
  preferences,
  update,
  editing,
  onStopEditing,
  initialFinance,
  today,
}: Omit<Hub, "offered"> & {
  editing: boolean;
  onStopEditing: () => void;
  initialFinance?: FinanceInitial;
  today: string;
}): ReactElement {
  if (module === null)
    return (
      <EmptyState
        description={copyPt.analyticsNoAccess}
        title={copyPt.analyticsNoAnalyticsToDisplay}
      />
    );
  if (module === undefined || role === null)
    return <div aria-busy="true" className={styles.pending} />;
  return (
    <div className={cn(styles.module, motion.enter)} key={module}>
      <ModuleBody
        editing={editing}
        initialFinance={initialFinance}
        layout={preferences?.layouts[module]}
        module={module}
        onLayout={(layout) =>
          update((current) => ({ ...current, layouts: { ...current.layouts, [module]: layout } }))
        }
        onStopEditing={onStopEditing}
        role={role}
        today={today}
      />
    </div>
  );
}

function AnalyticsHub({
  personId,
  today,
  initialFinance,
  heading,
}: HubProps & { heading: "page" | "none" }): ReactElement {
  const { role, offered, module, preferences, update } = useHubModule(personId);
  const [editing, setEditing] = useState(false);
  const personalisable = Boolean(role && module && analyticsCardsFor(role, module).length > 0);

  function change(next: AnalyticsModule): void {
    if (next === module) return;
    setEditing(false);
    update((current) => ({ ...current, module: next }));
    globalThis.history.pushState(null, "", moduleAddress(next));
  }

  return (
    <div className={styles.hub} data-heading={heading}>
      <header className={cn(styles.header, motion.enter)}>
        {heading === "page" && <h1 className={styles.title}>{copyPt.analytics}</h1>}
        {module ? <ModuleSwitch modules={offered} onChange={change} value={module} /> : null}
        {personalisable && (
          <PersonaliseButton editing={editing} onToggle={() => setEditing(!editing)} />
        )}
      </header>
      <HubBody
        editing={editing}
        initialFinance={initialFinance}
        module={module}
        onStopEditing={() => setEditing(false)}
        preferences={preferences}
        role={role}
        today={today}
        update={update}
      />
    </div>
  );
}
