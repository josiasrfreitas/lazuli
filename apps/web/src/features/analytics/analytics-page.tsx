"use client";

import copyPt from "../../i18n/pt";
import { Button, EmptyState } from "@lazuli/ui";
import { Tabs, TabsList, TabsTab } from "@lazuli/ui/components/tabs";
import { cn } from "@lazuli/ui/lib/utils";
import { Check, LayoutGrid } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactElement } from "react";

import type { StaffRole } from "@lazuli/auth/roles";

import { useStaffAccess } from "~/lib/staff-access-context";

import motion from "../catalog-blocks/motion.module.css";
import styles from "./hub.module.css";
import { analyticsCardsFor } from "./card-catalog";
import { useAddressParam } from "../finance-analytics/use-address-param";
import { periodFrom, type PeriodMonths } from "./blocks/money-model";
import { PeriodControl } from "./blocks/period-control";
import { ModuleBody } from "./module-body";
import {
  MODULE_LABEL,
  MODULE_TITLE,
  modulesFor,
  shownModule,
  type AnalyticsModule,
} from "./modules";
import type { AnalyticsPreferences } from "./layout";
import { addressFor, memoryStep, MODULE_PARAMS, pinnedAddress } from "./module-address";
import { useAnalyticsPreferences, type UpdatePreferences } from "./use-preferences";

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
    <div className={styles.personalise} data-personalise="">
      <Button
        aria-pressed={editing}
        onClick={onToggle}
        size="sm"
        variant={editing ? "secondary" : "ghost"}
      >
        {editing ? <Check aria-hidden="true" /> : <LayoutGrid aria-hidden="true" />}
        {editing ? copyPt.finish : copyPt.analyticsCustomize}
      </Button>
    </div>
  );
}

/**
 * Keeps the address and the memory in step with the module shown. An address naming a module this
 * profile cannot open is corrected to the one shown; an address with none of the module's
 * parameters (Analytics opened from the menu) gets back the subject, semester and year the person
 * left it on; from then on the module and its parameters are remembered as they change.
 */
function useModuleMemory({
  module,
  preferences,
  update,
  search,
  inherited,
}: {
  module: AnalyticsModule | null | undefined;
  preferences: AnalyticsPreferences | null;
  update: UpdatePreferences;
  search: Pick<URLSearchParams, "get">;
  inherited: boolean;
}): void {
  const looked = useRef(false);
  useEffect(() => {
    if (!module || !preferences) return;
    const { replace, remember } = memoryStep({
      href: globalThis.location.href,
      search,
      module,
      remembered: preferences.module,
      saved: preferences.addresses[module],
      first: !looked.current,
      inherited,
    });
    looked.current = true;
    if (replace) globalThis.history.replaceState(null, "", replace);
    if (remember)
      update((current) => ({
        ...current,
        module,
        addresses: { ...current.addresses, [module]: remember },
      }));
  }, [module, preferences, update, search, inherited]);
}

/** The browser tab names the module open, as the former pages did (Financeiro had its own). */
const TAB_TITLE: Record<AnalyticsModule, string> = {
  ...MODULE_TITLE,
  financeiro: copyPt.analyticsMoney,
};

function useModuleTitle(module: AnalyticsModule | null | undefined): void {
  useEffect(() => {
    if (!module) return;
    const previous = document.title;
    document.title = `${TAB_TITLE[module]} | Lazuli`;
    return () => {
      document.title = previous;
    };
  }, [module]);
}

/**
 * The module shown and the person's preferences. `module` is undefined for one tick while the
 * stored layout is read, so cards are not fetched twice or rearranged on arrival; null when the
 * profile may open no module.
 */
const NO_PARAMS = new URLSearchParams();

function useHubModule(
  personId: string,
  inherited: boolean,
): {
  role: StaffRole | null;
  offered: AnalyticsModule[];
  module: AnalyticsModule | null | undefined;
  preferences: AnalyticsPreferences | null;
  update: (change: (current: AnalyticsPreferences) => AnalyticsPreferences) => void;
} {
  const { role } = useStaffAccess();
  const address = useSearchParams();
  // The previous person's address is not read for this one: it waits to be replaced by theirs.
  const search = inherited ? NO_PARAMS : address;
  const [preferences, update] = useAnalyticsPreferences(personId);
  const offered = role === null ? [] : modulesFor(role);
  const requested = search.get("modulo");
  const module =
    preferences === null
      ? undefined
      : shownModule({ requested, remembered: preferences.module, offered });

  useModuleMemory({ module, preferences, update, search, inherited });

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
  period,
  today,
}: Omit<Hub, "offered"> & {
  editing: boolean;
  onStopEditing: () => void;
  period: PeriodMonths;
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
        layout={preferences?.layouts[module]}
        module={module}
        onLayout={(layout) =>
          update((current) => ({ ...current, layouts: { ...current.layouts, [module]: layout } }))
        }
        onStopEditing={onStopEditing}
        period={period}
        role={role}
        today={today}
      />
    </div>
  );
}

type Scope = { personId: string; search: string; inheritedFrom: string | null };

/**
 * Whose address this is. When the person signed in changes without the page unmounting, an
 * address still as the previous person left it (with a module's parameters) is theirs, not a link
 * the new person followed; it stays inherited until the address changes.
 */
export function nextScope(scope: Scope, { personId, search }: Omit<Scope, "inheritedFrom">): Scope {
  if (scope.personId === personId)
    return scope.search === search ? scope : { ...scope, search, inheritedFrom: null };
  const params = new URLSearchParams(search);
  const hasAddress = params.has("modulo") || MODULE_PARAMS.some((key) => params.has(key));
  const left = scope.search === search && hasAddress;
  return { personId, search, inheritedFrom: left ? search : null };
}

function AnalyticsHub(props: HubProps & { heading: "page" | "none" }): ReactElement {
  const search = useSearchParams().toString();
  const [scope, setScope] = useState<Scope>({
    personId: props.personId,
    search,
    inheritedFrom: null,
  });
  const next = nextScope(scope, { personId: props.personId, search });
  if (next !== scope) setScope(next);
  // Each person starts afresh: the first look at the address, the editing mode.
  return <PersonHub {...props} inherited={next.inheritedFrom === search} key={props.personId} />;
}

function PersonHub({
  personId,
  today,
  heading,
  inherited,
}: HubProps & { heading: "page" | "none"; inherited: boolean }): ReactElement {
  const { role, offered, module, preferences, update } = useHubModule(personId, inherited);
  const [editing, setEditing] = useState(false);
  const [months, setMonths] = useAddressParam("meses");
  const period = periodFrom(months);
  useModuleTitle(heading === "page" ? module : null);
  const fixed = module === "financeiro";
  const personalisable = Boolean(
    !fixed && role && module && analyticsCardsFor(role, module).length > 0,
  );

  function change(next: AnalyticsModule): void {
    if (next === module || !module) return;
    setEditing(false);
    // The entry left names its module, so going back returns to it.
    const pinned = pinnedAddress(globalThis.location.href, module);
    if (pinned) globalThis.history.replaceState(null, "", pinned);
    update((current) => ({ ...current, module: next }));
    const params = preferences?.addresses[next];
    globalThis.history.pushState(
      null,
      "",
      addressFor(globalThis.location.href, { module: next, params }),
    );
  }

  return (
    <div className={styles.hub} data-heading={heading}>
      <header className={cn(styles.header, motion.enter)}>
        {heading === "page" && <h1 className={styles.title}>{copyPt.analytics}</h1>}
        {module ? <ModuleSwitch modules={offered} onChange={change} value={module} /> : null}
        {fixed && (
          <PeriodControl onChange={(next) => setMonths(String(next), "replace")} value={period} />
        )}
        {personalisable && (
          <PersonaliseButton editing={editing} onToggle={() => setEditing(!editing)} />
        )}
      </header>
      <HubBody
        editing={editing}
        module={module}
        onStopEditing={() => {
          setEditing(false);
          // Leaving with Esc returns focus to the toggle, not to the top of the page.
          globalThis.requestAnimationFrame(() =>
            document.querySelector<HTMLElement>("[data-personalise] button")?.focus(),
          );
        }}
        period={period}
        preferences={preferences}
        role={role}
        today={today}
        update={update}
      />
    </div>
  );
}
