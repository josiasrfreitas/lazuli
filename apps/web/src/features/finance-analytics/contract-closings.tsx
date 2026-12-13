import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { TableExportButton } from "~/components/table-export-button";
import { useState, type ReactElement } from "react";
import {
  Button,
  DataTable,
  SegmentedControl,
  SegmentedControlItem,
  type DataTableColumn,
} from "@lazuli/ui";
import { monthLabel } from "./chart-shared";
import { ContractClosingsChart } from "./contract-closings-chart";
import {
  averageContractCents,
  closingMeasures,
  closingValue,
  closingSummary,
  closingRows,
  closingGrowth,
  type ClosingChartMeasure,
  type ClosingMonth,
  type Closings,
} from "./contract-closings-model";
import { trpc } from "~/lib/trpc";
import { formatBRLFromCents, formatDateOnlyBR } from "~/lib/format";

const ISO_YEAR_LENGTH = 4;

const MONTH_KEY_LENGTH = 7;
const growthFormat = new Intl.NumberFormat("pt-BR", {
  style: "percent",
  maximumFractionDigits: 1,
  signDisplay: "exceptZero",
});

function ClosingSummary({
  data,
  measure,
}: {
  data: Closings;
  measure: ClosingChartMeasure;
}): ReactElement {
  const { totals, period } = closingSummary(data);
  const ticket = averageContractCents(totals, data.incompleteCount);
  const growth = closingGrowth(data, measure);
  return (
    <dl className="my-5 grid grid-cols-2 gap-5 border-y border-border py-4 sm:grid-cols-4">
      <div>
        <dt className="text-caption text-muted-foreground">
          {copyPt.contractedVolume} {period}
        </dt>
        <dd className="mt-1 font-numeric text-2xl font-semibold tabular-nums text-heading">
          {formatBRLFromCents(totals.projectedCents)}
        </dd>
      </div>
      <div>
        <dt className="text-caption text-muted-foreground">{copyPt.contractsClosed}</dt>
        <dd className="mt-1 font-numeric text-2xl font-semibold tabular-nums text-heading">
          {totals.count}
        </dd>
      </div>
      <div>
        <dt className="text-caption text-muted-foreground">{copyPt.averageContractValue}</dt>
        <dd className="mt-1 font-numeric text-2xl font-semibold tabular-nums text-heading">
          {ticket === null ? "—" : formatBRLFromCents(ticket)}
        </dd>
        <dd className="text-caption text-muted-foreground">
          {copyPt.contractedVolumeValueAndDueDateContracts}
        </dd>
      </div>
      <div className="col-span-2 sm:col-span-1">
        <dt className="text-caption text-muted-foreground">
          {copyPt.monthlyChangeWithSeparator} {measure === "count" ? "quantidade" : "volume"}
        </dt>
        <dd className="mt-1 font-numeric text-2xl font-semibold tabular-nums text-heading">
          {growth?.rate === null || !growth ? "—" : growthFormat.format(growth.rate)}
        </dd>
        <dd className="mt-1 text-caption text-muted-foreground">
          {growth
            ? formatMessage(
                copyPt.formatVs,
                monthLabel(growth.month),
                monthLabel(growth.previousMonth),
                growth.rate === null ? copyPt.notBasedOnThePreviousMonth : copyPt.monthsClosed,
              )
            : copyPt.waitingTwoMonthsClosed}
        </dd>
      </div>
    </dl>
  );
}

const columns: DataTableColumn<ClosingMonth & { id: string }>[] = [
  {
    id: "month",
    header: copyPt.closingMonth,
    cell: (row) => (
      <span className="capitalize">
        {monthLabel(row.month)} / {row.month.slice(0, ISO_YEAR_LENGTH)}
      </span>
    ),
  },
  ...closingMeasures.map((measure) => ({
    id: measure.id,
    header: measure.label,
    width: "medium" as const,
    numeric: true,
    cell: (row: ClosingMonth) => (
      <span className="font-numeric tabular-nums">{closingValue(row, measure.id)}</span>
    ),
  })),
];

function ClosingVisualization({
  data,
  view,
  measure,
}: {
  data: Closings;
  view: string;
  measure: ClosingChartMeasure;
}): ReactElement {
  const rows = closingRows(data);
  if (rows.length === 0)
    return (
      <p className="py-12 text-center text-muted-foreground">{copyPt.thisPeriodHasNotYetBegun}</p>
    );
  if (view === "table")
    return (
      <div className="h-80">
        <DataTable
          beforeTable={
            <TableExportButton
              source={{ listing: "Contratos fechados", filters: { year: data.year } }}
              criteria={[[copyPt.year, String(data.year)]]}
            />
          }
          label={copyPt.contractsClosedPerMonth}
          columns={columns}
          state={{
            kind: "data",
            rows: [...rows].toReversed().map((row) => ({ ...row, id: row.month })),
          }}
          empty={{
            title: copyPt.noContractsInThePeriod,
            description: copyPt.theContractsOfThisPeriodWillAppearHere,
          }}
          errorTitle="Não foi possível carregar os contratos"
          onRetry={() => {}}
        />
      </div>
    );
  if (rows.every((row) => row.count === 0))
    return (
      <p className="py-12 text-center text-muted-foreground">
        {copyPt.noContractsClosedThisPeriod}
      </p>
    );
  return (
    <ContractClosingsChart
      rows={rows}
      measure={measure}
      currentMonth={data.asOf.slice(0, MONTH_KEY_LENGTH)}
    />
  );
}

function ClosingBasis({ incompleteCount }: { incompleteCount: number }): ReactElement {
  return (
    <details className="mt-4 text-caption text-muted-foreground">
      <summary className="w-fit cursor-pointer rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {copyPt.howValuesAreCalculated}
        {incompleteCount > 0
          ? formatMessage(copyPt.formatIncompleteContracts, incompleteCount)
          : ""}
      </summary>
      <p className="mt-2 max-w-prose">
        {copyPt.nominalMonthlyFullTermMonthClosingChangeOriginalVolume}
      </p>
      {incompleteCount > 0 && (
        <p className="mt-2 text-warning">
          {incompleteCount} {copyPt.contractsWithoutValueOrTimeLimitOutVolumeR}
        </p>
      )}
    </details>
  );
}

export function ContractClosings({ year }: { year: number }): ReactElement {
  const query = trpc.finance.contractClosings.useQuery({ year });
  if (query.isError)
    return (
      <div role="alert">
        <p>{copyPt.couldNotLoadLocks}</p>
        <Button variant="secondary" onClick={() => void query.refetch()}>
          {copyPt.tryAgain2}
        </Button>
      </div>
    );
  if (!query.data) return <p role="status">{copyPt.loadingLocks}</p>;
  return <ClosingPanel data={query.data} />;
}
function ClosingPanel({ data }: { data: Closings }): ReactElement {
  const [view, setView] = useState("chart");
  const [measure, setMeasure] = useState<ClosingChartMeasure>("projectedCents");
  return (
    <section
      className="min-w-0 rounded-xl border border-border bg-card p-4 sm:p-5"
      aria-labelledby="contract-closings-title"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <ClosingPanelTitle />
        <SegmentedControl
          aria-label={copyPt.contractPreview}
          size="sm"
          value={view}
          onValueChange={(value) => {
            if (value) setView(value);
          }}
        >
          <SegmentedControlItem value="chart">{copyPt.chart}</SegmentedControlItem>
          <SegmentedControlItem value="table">{copyPt.table}</SegmentedControlItem>
        </SegmentedControl>
      </header>
      <ClosingSummary data={data} measure={measure} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          aria-label={copyPt.contractMeasurement}
          size="sm"
          value={measure}
          onValueChange={(value) => setMeasure(value === "count" ? "count" : "projectedCents")}
        >
          <SegmentedControlItem value="projectedCents">{copyPt.volumeInR}</SegmentedControlItem>
          <SegmentedControlItem value="count">{copyPt.quantity}</SegmentedControlItem>
        </SegmentedControl>
        {data.asOf.startsWith(`${data.year}-`) && (
          <p className="text-caption text-muted-foreground">
            {copyPt.until} {formatDateOnlyBR(data.asOf)} ·{" "}
            {monthLabel(data.asOf.slice(0, MONTH_KEY_LENGTH))} {copyPt.inProgress2}
          </p>
        )}
      </div>
      <ClosingVisualization data={data} view={view} measure={measure} />
      <ClosingBasis incompleteCount={data.incompleteCount} />
    </section>
  );
}

function ClosingPanelTitle(): ReactElement {
  return (
    <div>
      <h2
        id="contract-closings-title"
        className="text-(length:--lz-text-h3) leading-7 font-semibold text-heading"
      >
        {copyPt.contractedVolume}
      </h2>
      <p className="mt-1 text-caption text-muted-foreground">
        {copyPt.forMonthClosingFullDeadlineEachContract}
      </p>
    </div>
  );
}
