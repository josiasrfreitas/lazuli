"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { TableExportButton } from "~/components/table-export-button";
import { useState, type ReactElement, type ReactNode } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import Link from "next/link";
import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import { Button, DataTable, PencilLoader, type DataTableColumn } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import {
  formatAttendancePercent,
  formatBRLFromCents,
  formatDateOnlyBR,
  toDateOnlySaoPaulo,
} from "~/lib/format";
import { AnalyticsSections } from "./analytics-sections";
import { RevenueChart } from "./revenue-chart";
import { ClassTickets } from "./class-tickets";

import { AnalyticsDetails } from "./analytics-details";
import { CatalogExportButton } from "~/components/catalog-export-button";
import { annualRevenueExport, monthlyRevenueExport } from "../analytics/exports";
import { type Analytics, monthLabel } from "./chart-shared";
import { AnalyticsLoading } from "./finance-analytics-loading";
import { useAddressParam } from "./use-address-param";
import { useStaffAccess } from "~/lib/staff-access-context";

const MONTH_KEY_LENGTH = 7;
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;
/** The subjects of the page, by their address in `?secao=`. */
const SUBJECTS = { caixa: "cash", turmas: "classes", cobranca: "debt" } as const;
type Subject = (typeof SUBJECTS)[keyof typeof SUBJECTS];

/**
 * The financial analytics. On the single Analytics page it is `embedded`: the page owns the title
 * and the column, and `overview` draws the module's cards above this analysis. The year (`ano`) and
 * the subject (`secao`: caixa, turmas, cobranca) live in the address. A profile without
 * school-level billing (Coordenação) gets no analysis here, as the former `/financeiro` barred it:
 * only its cards from `overview` and a pointer to Receivables. The overdue students panel stays in
 * the full analysis.
 */
export function FinanceAnalyticsPage({
  initial,
  embedded = false,
  overview,
}: {
  initial?: { data: Analytics; updatedAt: number } | undefined;
  embedded?: boolean;
  overview?: (year: number) => ReactNode;
}): ReactElement {
  const totals = useStaffAccess().can("revenue-totals");
  const current = Number(toDateOnlySaoPaulo(new Date()).split("-")[0]);
  const [yearParam, setYearParam] = useAddressParam("ano");
  const requestedYear = Number(yearParam);
  const year =
    Number.isInteger(requestedYear) && requestedYear >= MIN_YEAR && requestedYear <= MAX_YEAR
      ? requestedYear
      : (initial?.data.year ?? current);
  const setYear = (next: number): void => setYearParam(String(next), "replace");
  if (!totals)
    return (
      <div className={pageClass(embedded)}>
        {overview?.(year)}
        <ReceivablesHeader embedded={embedded} />
      </div>
    );
  return (
    <TotalsPage
      embedded={embedded}
      initial={initial}
      overview={overview}
      setYear={setYear}
      year={year}
    />
  );
}

function pageClass(embedded: boolean): string {
  return embedded
    ? "w-full min-w-0 space-y-5"
    : "mx-auto w-full min-w-0 max-w-7xl space-y-5 p-4 sm:p-6 lg:p-8";
}

/** The server's read of the year, when it is the year asked for. */
function initialFor(
  initial: { data: Analytics; updatedAt: number } | undefined,
  year: number,
): { initialData?: Analytics; initialDataUpdatedAt?: number } {
  return initial?.data.year === year
    ? { initialData: initial.data, initialDataUpdatedAt: initial.updatedAt }
    : {};
}

/** The line shown while a year loads, naming the year still on screen when there is one. */
function Updating({ year, shown }: { year: number; shown: number | null }): ReactElement {
  return (
    <div className="flex items-center gap-2 text-caption text-muted-foreground">
      <PencilLoader size="sm" label={formatMessage(copyPt.formatUpdatingIndicatorsFor, year)} />
      <span>
        {shown === null
          ? formatMessage(copyPt.formatUpdating, year)
          : formatMessage(copyPt.formatLoadingShowing, year, shown)}
      </span>
    </div>
  );
}

function TotalsPage({
  initial,
  embedded,
  overview,
  year,
  setYear,
}: {
  initial: { data: Analytics; updatedAt: number } | undefined;
  embedded: boolean;
  overview: ((year: number) => ReactNode) | undefined;
  year: number;
  setYear: (year: number) => void;
}): ReactElement {
  const query = trpc.finance.analytics.useQuery(
    { year },
    { ...initialFor(initial, year), placeholderData: keepPreviousData },
  );
  return (
    <div className={pageClass(embedded)}>
      {overview?.(year)}
      <AnalyticsHeader embedded={embedded} year={year} setYear={setYear} />
      {query.isFetching && !query.isPending && (
        <Updating shown={query.isPlaceholderData ? query.data.year : null} year={year} />
      )}
      {query.isPending && <AnalyticsLoading />}
      {query.isError && (
        <div role="alert" className="space-y-3">
          <p>{copyPt.couldNotLoadIndicators}</p>
          <Button variant="secondary" onClick={() => void query.refetch()}>
            {copyPt.tryAgain2}
          </Button>
        </div>
      )}
      {query.data && (
        <div aria-busy={query.isFetching} className="space-y-5">
          <AnalyticsContent data={query.data} stale={query.isPlaceholderData || query.isError} />
        </div>
      )}
    </div>
  );
}

/** Embedded under the module's cards, the title names the detailed analysis, a step below. */
function PageTitle({ embedded, title }: { embedded: boolean; title: string }): ReactElement {
  return embedded ? (
    <h2 className="font-display text-xl leading-7 font-medium tracking-(--lz-tracking-display) text-heading">
      {copyPt.analyticsDetailedAnalysis}
    </h2>
  ) : (
    <h1 className="font-display text-(length:--lz-text-page-title) leading-7 font-medium tracking-(--lz-tracking-display) text-heading">
      {title}
    </h1>
  );
}

/**
 * Without revenue totals the module holds the overdue-instalments card and the way to
 * Recebíveis, as before the single page: the collection analysis stays with whoever sees totals.
 */
function ReceivablesHeader({ embedded }: { embedded: boolean }): ReactElement {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4">
      {embedded ? null : <PageTitle embedded={embedded} title={copyPt.financialAnalytics} />}
      <p className="text-sm text-muted-foreground">{copyPt.analyticsFinanceCollectionOnly}</p>
      <ReceivablesLink />
    </header>
  );
}

function ReceivablesLink(): ReactElement {
  return (
    <Button variant="secondary" nativeButton={false} render={<Link href="/recebiveis" />}>
      {copyPt.receivables}
      <ArrowUpRight aria-hidden="true" />
    </Button>
  );
}

function AnalyticsHeader({
  embedded,
  year,
  setYear,
}: {
  embedded: boolean;
  year: number;
  setYear: (year: number) => void;
}): ReactElement {
  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <PageTitle embedded={embedded} title={copyPt.financialVision} />
        <p className="mt-1 text-sm text-muted-foreground">
          {copyPt.receiptsCollectionsAndTuitionsPerClass}
        </p>
      </div>
      <YearSelector year={year} setYear={setYear} />
    </header>
  );
}
function YearSelector({
  year,
  setYear,
}: {
  year: number;
  setYear: (year: number) => void;
}): ReactElement {
  const utils = trpc.useUtils();
  const prefetch = (targetYear: number): void => {
    if (targetYear >= MIN_YEAR && targetYear <= MAX_YEAR)
      void utils.finance.analytics.prefetch({ year: targetYear });
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex items-center gap-3 rounded-lg border border-border bg-card p-1">
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={copyPt.previousYear}
          disabled={year <= MIN_YEAR}
          onClick={() => setYear(year - 1)}
          onMouseEnter={() => prefetch(year - 1)}
          onFocus={() => prefetch(year - 1)}
        >
          <ChevronLeft />
        </Button>
        <span aria-live="polite" className="font-numeric text-sm font-semibold tabular-nums">
          {year}
        </span>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={copyPt.nextYear}
          disabled={year >= MAX_YEAR}
          onClick={() => setYear(year + 1)}
          onMouseEnter={() => prefetch(year + 1)}
          onFocus={() => prefetch(year + 1)}
        >
          <ChevronRight />
        </Button>
      </div>
      <ReceivablesLink />
    </div>
  );
}
/*
 * The catalog spreadsheets of Caixa: the year's charges and settlement (`receita_anual`) on the
 * figures, the months to date (`receita_mensal`) on the chart; the monthly table keeps its own.
 */
function CashPanels({ data, stale }: { data: Analytics; stale: boolean }): ReactElement {
  const today = toDateOnlySaoPaulo(new Date());
  return (
    <>
      <div className="flex justify-end">
        <CatalogExportButton
          header
          label={copyPt.analyticsDownloadYearCharges}
          request={annualRevenueExport(data.year)}
          stale={stale}
        />
      </div>
      <AnalyticsMetrics data={data} />
      <RevenueChart
        actions={
          <CatalogExportButton
            header
            label={copyPt.analyticsDownloadMonthly}
            request={monthlyRevenueExport({ year: data.year, today })}
            stale={stale}
          />
        }
        data={data}
      />
      <MonthlyTable data={data} stale={stale} />
    </>
  );
}

function AnalyticsContent({ data, stale }: { data: Analytics; stale: boolean }): ReactElement {
  const [subject, setSubject] = useAddressParam("secao");
  const tab: Subject = Object.hasOwn(SUBJECTS, subject ?? "")
    ? SUBJECTS[subject as keyof typeof SUBJECTS]
    : "cash";
  const setTab = (next: string): void => {
    const entry = Object.entries(SUBJECTS).find(([, value]) => value === next);
    setSubject(entry?.[0] ?? "", "push");
  };
  return (
    <>
      <AnalyticsSections
        active={tab}
        setActive={setTab}
        sections={{
          cash: copyPt.cash,
          classes: copyPt.tuitionPaymentsByClass,
          debt: copyPt.charge,
        }}
      />
      {tab === "cash" && <CashPanels data={data} stale={stale} />}
      {tab === "classes" && <ClassTickets key={data.year} year={data.year} />}
      {tab === "debt" && <AnalyticsDetails data={data} stale={stale} />}
      <p className="pb-4 text-caption text-muted-foreground">
        {copyPt.positionIn} {formatDateOnlyBR(data.asOf)}
        {copyPt.chargesReflectRecordedAdjustmentsAndExcludeCanceledOrdersAnd}
      </p>
    </>
  );
}
/** The year's figures; exported for tests. */
export function AnalyticsMetrics({ data }: { data: Analytics }): ReactElement {
  const collection = data.maturedCents > 0 ? data.settledMaturedCents / data.maturedCents : null;
  return (
    <dl className="grid gap-px overflow-hidden rounded-xl border border-transparent bg-border bg-clip-padding sm:grid-cols-2 xl:grid-cols-4">
      <Metric
        label={copyPt.receivedInTheYear}
        value={formatBRLFromCents(data.receivedCents)}
        detail={formatMessage(copyPt.formatCashRecordedOn, data.year)}
        accent
      />
      <Metric
        label={copyPt.yearCollections}
        value={formatBRLFromCents(data.expectedCents)}
        detail="Pelo vencimento · inclui meses futuros"
      />
      <Metric
        label={copyPt.overdueBalanceToday}
        value={formatBRLFromCents(data.overdueCents)}
        detail={formatMessage(copyPt.formatPayersAllYears, data.overduePayers)}
      />
      <Metric
        label={copyPt.settlementToDate}
        value={formatAttendancePercent(collection)}
        detail={formatMessage(copyPt.formatInstallmentsForOverdueOrDueToday, data.year)}
      >
        <SettlementAmounts data={data} />
      </Metric>
    </dl>
  );
}
/** The amounts behind the settlement rate, which the former catalog view showed on their own. */
function SettlementAmounts({ data }: { data: Analytics }): ReactElement {
  return (
    <dd className="grid gap-0.5 text-caption text-muted-foreground">
      <span>
        {copyPt.analyticsDueToDate}{" "}
        <strong className="font-numeric font-medium text-foreground tabular-nums">
          {formatBRLFromCents(data.maturedCents)}
        </strong>
      </span>
      <span>
        {copyPt.analyticsSettledAgainstAmountsDue}{" "}
        <strong className="font-numeric font-medium text-foreground tabular-nums">
          {formatBRLFromCents(data.settledMaturedCents)}
        </strong>
      </span>
    </dd>
  );
}
function Metric({
  label,
  value,
  detail,
  accent = false,
  children,
}: {
  label: string;
  value: string;
  detail: string;
  accent?: boolean;
  children?: ReactNode;
}): ReactElement {
  return (
    <div className="grid gap-2 bg-card p-5 sm:p-6">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd
        className={`font-numeric text-3xl font-semibold tracking-tight tabular-nums ${accent ? "text-success" : "text-heading"}`}
      >
        {value}
      </dd>
      <dd className="text-caption text-muted-foreground">{detail}</dd>
      {children}
    </div>
  );
}
type MonthlyRow = Analytics["months"][number] & { id: string };
/** The month-by-month table, collapsed until asked; exported for tests. */
export function MonthlyTable({ data, stale }: { data: Analytics; stale: boolean }): ReactElement {
  const [expanded, setExpanded] = useState(false);
  return (
    <section>
      <Button variant="ghost" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {copyPt.seeMonthlyValuesFullYear}
      </Button>
      {expanded && (
        <div className="mt-3 h-96">
          <DataTable
            onRetry={() => {}}
            errorTitle="Não foi possível carregar os valores"
            empty={{ title: copyPt.noValues, description: copyPt.noMovementInThePeriod }}
            beforeTable={
              <TableExportButton
                source={{ listing: "Fluxo de caixa", filters: { year: data.year } }}
                criteria={[[copyPt.year, String(data.year)]]}
                stale={stale}
              />
            }
            label={copyPt.monthlyFinancialDetail}
            columns={monthlyColumns(data)}
            state={{
              kind: "data",
              rows: data.months.map((month) => ({ ...month, id: month.month })),
            }}
          />
        </div>
      )}
    </section>
  );
}
function monthlyColumns(data: Analytics): DataTableColumn<MonthlyRow>[] {
  return [
    {
      id: "month",
      header: copyPt.month,
      cell: (row) => (
        <span className="capitalize">
          {monthLabel(row.month)} / {data.year}
        </span>
      ),
    },
    {
      id: "expected",
      header: copyPt.charges,
      numeric: true,
      cell: (row) => (
        <span className="font-numeric tabular-nums">{formatBRLFromCents(row.expectedCents)}</span>
      ),
    },
    {
      id: "received",
      header: copyPt.received,
      numeric: true,
      cell: (row) => (
        <span className="font-numeric tabular-nums">
          {row.month > data.asOf.slice(0, MONTH_KEY_LENGTH)
            ? "—"
            : formatBRLFromCents(row.receivedCents)}
        </span>
      ),
    },
    {
      id: "balance",
      header: copyPt.currentBalanceOfCharges,
      numeric: true,
      cell: (row) => (
        <span className="font-numeric tabular-nums">{formatBRLFromCents(row.balanceCents)}</span>
      ),
    },
  ];
}
