"use client";

import copyPt from "../../i18n/pt";
import { formatMessage } from "../../i18n/format-message";
import { EmptyState } from "@lazuli/ui";
import { Tabs, TabsList, TabsTab } from "@lazuli/ui/components/tabs";
import { cn } from "@lazuli/ui/lib/utils";
import { useMemo, type ReactElement } from "react";

import { trpc } from "~/lib/trpc";

import motion from "../catalog-blocks/motion.module.css";
import { ReadError, ViewLoading } from "../catalog-blocks/result-states";
import styles from "./analytics.module.css";
import { PageFrameA } from "./frame";
import { PeriodSelect } from "./period-control";
import {
  currentYear,
  shownModule,
  shownSemester,
  yearOptions,
  type AnalyticsPeriod,
  type AnalyticsPreferences,
} from "./period";
import { SpreadsheetActionSeam } from "./spreadsheet-seam";
import { useAnalyticsPreferences } from "./use-preferences";
import { useViewResults } from "./use-view-results";
import { ViewCardBody, ViewCardFrame } from "./view-card";
import {
  followsPeriod,
  MODULE_LABEL,
  offeredModules,
  offeredViews,
  type AnalyticsModule,
  type AnalyticsView,
} from "./views";

/*
 * The Analytics page (issue #365), composition A · "Conversa ao centro": the page header, a toolbar
 * with the module tabs and the period, then a grid of view cards. What a person sees comes from
 * `catalog.list` (which items they may run) and `catalog.run` (the rows or a typed refusal): the
 * page never checks a role. A module with no view the person may see is not offered; with a
 * single module the tabs give way to its name.
 */

const LISTING_STALE_MS = 300_000;
const SKELETON_CARDS = 3;

type PeriodText = { label: string; emptyWhen: string };

function periodText(
  view: AnalyticsView,
  { period, semester, today }: { period: AnalyticsPeriod; semester: string | null; today: string },
): PeriodText {
  const kinds = new Set(Object.values(view.reads).map((read) => read.period));
  if (kinds.has("semester")) {
    if (semester === null)
      return { label: copyPt.analyticsCurrentSemester, emptyWhen: copyPt.analyticsThisSemester };

    return {
      label: formatMessage(copyPt.analyticsSemester, semester),
      emptyWhen: formatMessage(copyPt.analyticsInSemester, semester),
    };
  }
  if (kinds.has("year-months") || kinds.has("year-filter")) {
    const ongoing = period.year === currentYear(today);
    return {
      label: ongoing
        ? formatMessage(copyPt.analyticsYearToDate, period.year)
        : formatMessage(copyPt.analyticsYear, period.year),
      emptyWhen: formatMessage(copyPt.formatIn2, period.year),
    };
  }
  return { label: copyPt.analyticsAsOfToday, emptyWhen: copyPt.analyticsToday };
}

function ViewCard({
  view,
  period,
  semester,
  today,
}: {
  view: AnalyticsView;
  period: AnalyticsPeriod;
  semester: string | null;
  today: string;
}): ReactElement {
  const data = useViewResults({ view, period, today });
  const text = periodText(view, { period, semester, today });
  return (
    <ViewCardFrame
      actions={<SpreadsheetActionSeam data={data} today={today} period={period} view={view} />}
      busy={data.state === "ready" && data.fetching}
      periodLabel={text.label}
      view={view}
    >
      <ViewCardBody data={data} emptyWhen={text.emptyWhen} view={view} />
    </ViewCardFrame>
  );
}

function SkeletonGrid(): ReactElement {
  return (
    <div className={styles.grid}>
      {Array.from({ length: SKELETON_CARDS }, (_slot, index) => (
        <div className={styles.card} key={index}>
          <span className={cn("block h-4 w-40 rounded-sm bg-muted", motion.shimmer)} />
          <ViewLoading chartHeight="sm" />
        </div>
      ))}
    </div>
  );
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
      onValueChange={(next) => onChange(next as AnalyticsModule)}
      value={value}
      variant="underline"
    >
      <TabsList aria-label={copyPt.analyticsModule}>
        {modules.map((module) => (
          <TabsTab key={module} value={module}>
            {MODULE_LABEL[module]}
          </TabsTab>
        ))}
      </TabsList>
    </Tabs>
  );
}

function PeriodInput({
  module,
  names,
  semester,
  year,
  years,
  remember,
}: {
  /** The module whose period to choose; null when none of its views follows a period. */
  module: AnalyticsModule | null;
  names: readonly string[];
  semester: string | null;
  year: number;
  years: readonly number[];
  remember: (next: Partial<AnalyticsPreferences>) => void;
}): ReactElement | null {
  if (module === "financeiro")
    return (
      <PeriodSelect
        label={copyPt.year}
        onChange={(next) => remember({ year: Number(next) })}
        options={years.map((option) => ({ value: String(option), label: String(option) }))}
        value={String(year)}
      />
    );
  if (module === null || semester === null) return null;
  return (
    <PeriodSelect
      label={copyPt.semester}
      onChange={(next) => remember({ semester: next })}
      options={names.map((name) => ({ value: name, label: name }))}
      value={semester}
    />
  );
}

/** The page once the listing and the remembered choice are known. */
function AnalyticsContent({
  views,
  preferences,
  remember,
  semesterNames: names,
  today,
}: {
  views: readonly AnalyticsView[];
  preferences: AnalyticsPreferences;
  remember: (next: Partial<AnalyticsPreferences>) => void;
  semesterNames: readonly string[];
  today: string;
}): ReactElement {
  const modules = offeredModules(views);
  const module = shownModule(preferences.module, modules);
  if (module === null)
    return (
      <EmptyState
        description={copyPt.analyticsNoAccess}
        title={copyPt.analyticsNoAnalyticsToDisplay}
      />
    );
  const chosen = shownSemester(preferences.semester, names);
  // The current semester is the catalog's default: asking for it by name would fetch twice.
  const period: AnalyticsPeriod = {
    semester: chosen === names[0] ? null : chosen,
    year: preferences.year,
  };
  const years = yearOptions(today);
  if (!years.includes(preferences.year)) years.push(preferences.year);
  const shown = views.filter((view) => view.module === module);
  return (
    <div className={styles.content}>
      <div className={cn(styles.toolbar, motion.enter)}>
        <ModuleSwitch
          modules={modules}
          onChange={(next) => remember({ module: next })}
          value={module}
        />
        <div className={styles.toolbarEnd}>
          <PeriodInput
            module={shown.some((view) => followsPeriod(view)) ? module : null}
            names={names}
            remember={remember}
            semester={chosen}
            year={preferences.year}
            years={years}
          />
        </div>
      </div>
      <div className={cn(styles.grid, motion.stagger)} key={module}>
        {shown.map((view) => (
          <ViewCard key={view.id} period={period} semester={chosen} today={today} view={view} />
        ))}
      </div>
    </div>
  );
}

export function AnalyticsPage({
  personId,
  today,
}: {
  personId: string;
  /** Today in America/Sao_Paulo, `YYYY-MM-DD`, from the server. */
  today: string;
}): ReactElement {
  return (
    <PageFrameA title={copyPt.analytics}>
      <AnalyticsWorkspace personId={personId} today={today} />
    </PageFrameA>
  );
}

/**
 * The body of the Analytics page without its frame: the toolbar and the grid of view cards. The
 * Início without chat shows it inside its own frame, beside Pendências.
 */
export function AnalyticsWorkspace({
  personId,
  today,
}: {
  personId: string;
  /** Today in America/Sao_Paulo, `YYYY-MM-DD`, from the server. */
  today: string;
}): ReactElement {
  const listing = trpc.catalog.list.useQuery(undefined, { staleTime: LISTING_STALE_MS });
  const semesters = trpc.dashboard.pedagogicalPeriods.useQuery(undefined, {
    staleTime: LISTING_STALE_MS,
  });
  const fallback = useMemo(
    () => ({ module: null, semester: null, year: currentYear(today) }),
    [today],
  );
  const [preferences, remember] = useAnalyticsPreferences({ personId, fallback });
  let body: ReactElement;
  if (listing.isError)
    body = (
      <div className={styles.toolbar}>
        <div className="w-full max-w-xl">
          <ReadError onRetry={() => void listing.refetch()} />
        </div>
      </div>
    );
  else if (listing.data === undefined || preferences === null)
    body = (
      <div className={styles.content}>
        <SkeletonGrid />
      </div>
    );
  else
    body = (
      <AnalyticsContent
        preferences={preferences}
        remember={remember}
        semesterNames={semesters.data?.periods.map((term) => term.period) ?? []}
        today={today}
        views={offeredViews(listing.data.items)}
      />
    );
  return body;
}
