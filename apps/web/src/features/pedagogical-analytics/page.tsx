"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";
import type { CardPeriod } from "../analytics/card-props";
import { useSearchParams } from "next/navigation";
import { CalendarDays, SlidersHorizontal } from "lucide-react";
import { Button, EmptyState, Popover, PopoverContent, PopoverTrigger } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { formatDateOnlyBR } from "~/lib/format";
import { Dropdown } from "./dropdown";
import { scenarios, type Scenario } from "./retention-demo";
import { QueryNotice } from "../finance-analytics/query-notice";
import { demoPeriods, demoToday } from "./demo";
import { LayoutContext, Picker } from "./controls";
import { periodLabel, type Period } from "./model";
import { RetentionSection } from "./retention";
import { IndicatorsSection } from "./indicators";
import { DemandSection } from "./demand";
import styles from "./pedagogical.module.css";
const sections = {
  permanencia: copyPt.retention,
  indicadores: copyPt.educationalIndicators,
  espera: copyPt.waitAndPpt,
};
/**
 * The pedagogical analytics. On the single Analytics page it is `embedded`: the page owns the
 * title and the column, and `overview` draws the module's cards above this analysis, following
 * the semester chosen in its controls. The subject (`secao`), the period (`periodo`) and the demonstration
 * (`demo`) live in the address.
 */
export function PedagogicalAnalytics({
  embedded = false,
  overview,
}: {
  embedded?: boolean;
  overview?: (period: CardPeriod) => ReactNode;
} = {}): ReactElement {
  const search = useSearchParams();
  const demo = search.get("demo") === "1";
  const section = sectionFrom(search.get("secao"));
  const [layout, setLayout] = useState<"overview" | "history" | "detail">("overview");
  const [scenario, setScenario] = useState<Scenario>("reference");
  const { period, periods, result, query, setRequested } = usePeriods({
    section,
    demo,
    requested: search.get("periodo") ?? "",
  });
  const activeLayout = demo ? layout : "overview";
  return (
    <div className={styles.page} data-embedded={embedded} data-layout={activeLayout}>
      {result &&
        overview?.(
          cardPeriod({ today: result.today, period, current: periods[0], demo, scenario }),
        )}
      <Heading
        demo={demo}
        embedded={embedded}
        overview={overview !== undefined}
        period={period}
        periods={periods}
        section={section}
        select={setRequested}
      />
      {demo && (
        <DemoMenu
          section={section}
          scenario={scenario}
          layout={layout}
          setLayout={setLayout}
          setScenario={(value) => {
            setScenario(value);
            setRequested("");
          }}
        />
      )}
      <LayoutContext.Provider value={activeLayout}>
        {result ? (
          <Subject
            key={String(demo)}
            demo={demo}
            section={section}
            expanded={activeLayout === "detail"}
            scenario={scenario}
            period={period}
            periods={periods}
            today={result.today}
            select={setRequested}
          />
        ) : (
          <QueryNotice failed={query.isError} retry={() => void query.refetch()} />
        )}
      </LayoutContext.Provider>
    </div>
  );
}
type Layout = "overview" | "detail" | "history";
function sectionFrom(incoming: string | null): Section {
  return incoming && Object.hasOwn(sections, incoming) ? (incoming as Section) : "permanencia";
}
/** What the module's cards follow: the semester chosen here, or none before the first. */
/** What the cards follow: the chosen semester (null when it is the current one), mode and scenario. */
function cardPeriod({
  today,
  period,
  current,
  demo,
  scenario,
}: {
  today: string;
  period: Period | undefined;
  current: Period | undefined;
  demo: boolean;
  scenario: Scenario;
}): CardPeriod {
  return {
    semester: period && period.id !== current?.id ? period : null,
    year: Number(today.slice(0, YEAR_LENGTH)),
    today,
    demo,
    scenario,
  };
}
type Section = keyof typeof sections;
const YEAR_LENGTH = 4;
function usePeriods({
  section,
  demo,
  requested,
}: {
  section: Section;
  demo: boolean;
  requested: string;
}): {
  periods: Period[];
  period: Period | undefined;
  result: { periods: Period[]; today: string } | undefined;
  query: Pick<ReturnType<typeof trpc.dashboard.pedagogicalPeriods.useQuery>, "isError" | "refetch">;
  setRequested: (value: string) => void;
} {
  const query = trpc.dashboard.pedagogicalPeriods.useQuery(undefined, { enabled: !demo });
  const result = demo ? { periods: demoPeriods, today: demoToday } : query.data;

  const catalog = result?.periods ?? [];
  const periods = section === "permanencia" ? catalog.filter((term) => term.previous) : catalog;
  const period = periods.find((term) => term.id === requested) ?? periods[0];
  return { period, periods, result, query, setRequested: selectPeriod };
}
/** Title, subject, period and the way into the demonstration. */
function Heading({
  embedded,
  overview,
  demo,
  section,
  period,
  periods,
  select,
}: {
  embedded: boolean;
  overview: boolean;
  demo: boolean;
  section: Section;
  period: Period | undefined;
  periods: Period[];
  select: (id: string) => void;
}): ReactElement {
  return (
    <header className={styles.heading}>
      {embedded ? (
        <h2 className={overview ? undefined : "sr-only"}>
          {overview ? copyPt.analyticsDetailedAnalysis : copyPt.academicAnalytics}
        </h2>
      ) : (
        <h1>{copyPt.academicAnalytics}</h1>
      )}
      {demo && <small className="text-muted-foreground">{copyPt.demonstrationData}</small>}
      <Dropdown
        label={copyPt.subject}
        options={sections}
        value={section}
        change={(value) => navigate("secao", value)}
      />
      {period && (
        <PeriodControl section={section} period={period} periods={periods} select={select} />
      )}
      {!demo && (
        <Button variant="ghost" size="sm" onClick={() => navigate("demo", "1")}>
          {copyPt.seeDemonstration}
        </Button>
      )}
    </header>
  );
}
function PeriodControl({
  section,
  period,
  periods,
  select,
}: {
  section: Section;
  period: Period;
  periods: Period[];
  select: (id: string) => void;
}): ReactElement {
  return (
    <div className={styles.period}>
      <Picker
        label={section === "permanencia" ? copyPt.academicTurn : copyPt.academicPeriod}
        value={period.id}
        options={periods.map((term) => ({
          id: term.id,
          label: section === "permanencia" ? periodLabel(term) : term.period,
        }))}
        change={select}
      />
      <span>
        {formatDateOnlyBR(period.start)} {copyPt.toLabel} {formatDateOnlyBR(period.end)}
      </span>
    </div>
  );
}
function DemoMenu({
  section,
  layout,
  scenario,
  setScenario,
  setLayout,
}: {
  section: Section;
  layout: Layout;
  scenario: Scenario;
  setScenario: (s: Scenario) => void;
  setLayout: (l: Layout) => void;
}): ReactElement {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div className={styles.demo}>
      <Popover open={menuOpen} onOpenChange={setMenuOpen}>
        <PopoverTrigger render={<Button variant="secondary" size="sm" />}>
          <SlidersHorizontal aria-hidden="true" />
          {copyPt.demo}
        </PopoverTrigger>
        <PopoverContent size="menu" side="top" align="end" aria-label={copyPt.demonstrationData}>
          <div className={styles.demoOptions}>
            {section === "permanencia" && (
              <Dropdown
                label={copyPt.demonstrationScenario}
                options={scenarios}
                value={scenario}
                change={(value) => {
                  setScenario(value);
                  setMenuOpen(false);
                }}
              />
            )}
            <strong>{copyPt.demoPreview}</strong>
            {(
              [
                ["overview", copyPt.overview],
                ["history", copyPt.chartFirst],
                ["detail", copyPt.openDetail],
              ] as const
            ).map(([value, label]) => (
              <Button
                key={value}
                size="sm"
                variant={layout === value ? "secondary" : "ghost"}
                aria-pressed={layout === value}
                onClick={() => {
                  setLayout(value);
                  setMenuOpen(false);
                }}
              >
                {label}
              </Button>
            ))}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setMenuOpen(false);
                navigate("demo", "");
              }}
            >
              {copyPt.backToSchoolData}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
function addressWith(key: string, value: string): URL {
  const url = new URL(globalThis.location.href);
  if (value) url.searchParams.set(key, value);
  else url.searchParams.delete(key);
  return url;
}
function navigate(key: string, value: string): void {
  globalThis.history.pushState(null, "", addressWith(key, value));
}
/** The chosen period is part of the address; changing it replaces the entry, as before. */
function selectPeriod(id: string): void {
  globalThis.history.replaceState(null, "", addressWith("periodo", id));
}
type ReportProps = { demo: boolean; expanded: boolean; section: string };
function Subject({
  demo,
  expanded,
  section,
  scenario,
  period,
  periods,
  today,
  select,
}: ReportProps & {
  scenario: Scenario;
  period: Period | undefined;
  periods: Period[];
  today: string;
  select: (id: string) => void;
}): ReactElement {
  if (section === "espera")
    return <DemandSection demo={demo} period={period} today={today} expanded={expanded} />;
  if (!period && section === "permanencia")
    return (
      <EmptyState
        icon={<CalendarDays aria-hidden="true" />}
        title={copyPt.thisComparisonNeedsADoubleSemesters}
        description={copyPt.whenSchoolHasTwoSemestersRegisteredContinuedOneOther}
      />
    );
  if (!period)
    return (
      <p>
        {copyPt.noAcademicPeriodStartedUntil} {formatDateOnlyBR(today)}.
      </p>
    );
  if (section === "permanencia")
    return (
      <RetentionSection
        key={demo ? scenario : "school"}
        scenario={scenario}
        period={period}
        periods={periods}
        select={select}
        today={today}
        demo={demo}
        expanded={expanded}
      />
    );
  return <IndicatorsSection period={period} demo={demo} expanded={expanded} />;
}
