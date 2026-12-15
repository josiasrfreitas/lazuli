"use client";

import type { ReactElement } from "react";

import { CatalogExportButton } from "~/components/catalog-export-button";

import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { monthlyExpensesExport, rollingRevenueExport, resultExport } from "../exports";
import {
  Block,
  BlockFailed,
  BlockLoading,
  Figure,
  Legend,
  type Placed,
  type ShapedMeta,
} from "./block";
import { SAME_DAYS } from "./block-loading";
import { MonthChart } from "./charts/month-chart";
import { axisMonthYear, dayMonth, reais, share } from "./format";
import {
  changeOver,
  closedTotal,
  daysOf,
  moneyMonths,
  paidCents,
  receivedCents,
  resultCents,
  splitPartial,
  type MoneyMonth,
  type PeriodMonths,
} from "./money-model";
import type { MoneySeries, Read } from "./use-money";

/*
 * Money over time: what came in against what falls due, what went out, and one minus the other.
 * The three draw the same months, read once by `finance.moneySeries`.
 */

const RECEIPTS: ShapedMeta = {
  id: "recebimentos",
  title: copyPt.receiptsAndForecasting,
  caption: copyPt.blocksReceiptsCaption,
  shape: {
    figures: [
      { value: 8, label: 17, detail: SAME_DAYS },
      { value: 8, label: 18 },
    ],
    legend: [copyPt.received, copyPt.blocksMonthInProgress, copyPt.blocksDueInMonth],
    body: { kind: "plot" },
    exports: true,
  },
};
const RESULT: ShapedMeta = {
  id: "resultado",
  title: copyPt.blocksResult,
  caption: copyPt.blocksResultCaption,
  shape: {
    figures: [
      { value: 8, label: 16 },
      { value: 8, label: 18, detail: SAME_DAYS },
    ],
    body: { kind: "plot" },
    note: copyPt.blocksOnlyRecordedExpenses,
    exports: true,
  },
};
const EXPENSES: ShapedMeta = {
  id: "despesas",
  title: copyPt.blocksExpenses,
  caption: copyPt.blocksExpensesCaption,
  shape: {
    figures: [
      { value: 8, label: 13, detail: SAME_DAYS },
      { value: 8, label: 17 },
    ],
    legend: [copyPt.paid, copyPt.blocksMonthInProgress],
    body: { kind: "plot" },
    exports: true,
  },
};

const rangeOf = (rows: readonly MoneyMonth[]): { from: string; to: string } => ({
  from: rows[0]!.month,
  to: rows.at(-1)!.month,
});

export const receivablesOf = (month: string): string => {
  const days = daysOf(month);
  return `/recebiveis?vencimentoDe=${days.from}&vencimentoAte=${days.to}`;
};

export const payablesOf = ({ from, to }: { from: string; to: string }): string =>
  `/parcelas-a-pagar?situacao=todas&de=${daysOf(from).from}&ate=${daysOf(to).to}`;

/** Loading and failure, the same for every block, in the room the block will take. */
export function unsettled(
  meta: ShapedMeta,
  { failed, retry }: Pick<Read<null>, "failed" | "retry">,
): NonNullable<Placed> {
  return failed
    ? { id: meta.id, card: <BlockFailed meta={meta} retry={retry} /> }
    : { id: meta.id, card: <BlockLoading meta={meta} />, loading: true };
}

/** This month so far against the same days of the month before, in words and a sign. */
function SameDays({
  current,
  previous,
  until,
}: {
  current: number;
  previous: number | null;
  until: string;
}): ReactElement | null {
  const change = changeOver(current, previous);
  if (change === null) return null;
  const sign = change >= 0 ? "+" : "−";
  return (
    <span title={reais(previous ?? 0)}>
      {formatMessage(copyPt.blocksSameDays, dayMonth(until), `${sign}${share(Math.abs(change))}`)}
    </span>
  );
}

type Drawn = { series: MoneySeries; rows: MoneyMonth[]; busy: boolean; since?: string | null };

/** "Desde ago/25", when the school's records start inside the period asked for. */
function sinceOf(rows: readonly MoneyMonth[], period: PeriodMonths): string | null {
  const first = rows[0];
  return first && rows.length < period
    ? formatMessage(copyPt.blocksSince, axisMonthYear(first.month))
    : null;
}

function Receipts({ series, rows, busy, since }: Drawn): ReactElement {
  const { current, previous, previousThrough, through } = series;
  const points = splitPartial(rows, receivedCents);
  return (
    <Block
      actions={
        <CatalogExportButton header request={rollingRevenueExport(rangeOf(rows))} stale={busy} />
      }
      busy={busy}
      figures={
        <>
          <Figure
            detail={
              <SameDays
                current={current.receivedCents}
                previous={receivedCents({ ...previous, partial: false })}
                until={previousThrough}
              />
            }
            format={reais}
            label={formatMessage(copyPt.blocksReceivedUntil, dayMonth(through))}
            lead
            tone="received"
            value={current.receivedCents}
          />
          <Figure format={reais} label={copyPt.blocksDueInMonth} value={current.expectedCents} />
        </>
      }
      href={receivablesOf(current.month)}
      legend={
        <Legend
          items={[
            { label: copyPt.received, mark: "line", tone: "received" },
            { label: copyPt.blocksMonthInProgress, mark: "open", tone: "received" },
            { label: copyPt.expected2, mark: "dashed" },
          ]}
        />
      }
      meta={RECEIPTS}
      since={since}
    >
      <MonthChart
        label={RECEIPTS.title}
        labels={{ value: copyPt.received, due: copyPt.blocksDueInMonth }}
        rows={points.map((point, index) => ({ ...point, due: rows[index]!.expectedCents }))}
        shape="line"
        today={through}
        tone="received"
      />
    </Block>
  );
}

export function receiptsBlock(money: Read<MoneySeries>, period: PeriodMonths): Placed {
  const series = money.data;
  if (!series) return unsettled(RECEIPTS, money);
  const rows = moneyMonths(series);
  if (rows.some((row) => row.hasRevenue))
    return {
      id: RECEIPTS.id,
      card: (
        <Receipts busy={money.busy} rows={rows} series={series} since={sinceOf(rows, period)} />
      ),
    };
  return {
    id: RECEIPTS.id,
    quiet: {
      id: RECEIPTS.id,
      text: copyPt.blocksNoReceipts,
      action: copyPt.openReceptibles,
      href: "/recebiveis",
    },
  };
}

/** The months the Início draws. */
export const HOME_MONTHS = 12;

const MONTH_MONEY: ShapedMeta = {
  id: "dinheiro-mes",
  title: copyPt.blocksMonthMoney,
  caption: copyPt.blocksMonthMoneyCaption,
  shape: {
    figures: [
      { value: 8, label: 17, detail: SAME_DAYS },
      { value: 8, label: 18 },
      { value: 8, label: 12 },
    ],
    legend: [copyPt.received, copyPt.blocksExpensesPaid, copyPt.blocksMonthInProgress],
    body: { kind: "plot" },
  },
};

function MonthMoney({ series, rows, busy }: Drawn): ReactElement {
  const { current, previous, previousThrough, through } = series;
  const spent = splitPartial(rows, paidCents);
  const recorded = rows.some((row) => row.hasExpenses);
  const until = dayMonth(through);
  return (
    <Block
      busy={busy}
      figures={
        <>
          <Figure
            detail={
              <SameDays
                current={current.receivedCents}
                previous={receivedCents({ ...previous, partial: false })}
                until={previousThrough}
              />
            }
            format={reais}
            label={formatMessage(copyPt.blocksReceivedUntil, until)}
            lead
            tone="received"
            value={current.receivedCents}
          />
          <Figure format={reais} label={copyPt.blocksDueInMonth} value={current.expectedCents} />
          {current.hasExpenses ? (
            <Figure
              format={reais}
              label={formatMessage(copyPt.blocksPaidUntil, until)}
              value={current.paidCents}
            />
          ) : null}
        </>
      }
      href="/analytics?modulo=financeiro"
      legend={
        <Legend
          items={[
            { label: copyPt.received, mark: "line", tone: "received" },
            ...(recorded
              ? [{ label: copyPt.blocksExpensesPaid, mark: "column", tone: "spent" } as const]
              : []),
            { label: copyPt.blocksMonthInProgress, mark: "open", tone: "received" },
          ]}
        />
      }
      meta={recorded ? MONTH_MONEY : { ...MONTH_MONEY, caption: copyPt.blocksMonthReceiptsCaption }}
      note={recorded ? undefined : copyPt.blocksNoExpenses}
    >
      <MonthChart
        label={MONTH_MONEY.title}
        labels={{ value: copyPt.received }}
        rows={splitPartial(rows, receivedCents).map((point, index) => {
          const row = rows[index]!;
          return {
            ...point,
            spentClosed: spent[index]!.closed,
            spentPartial: spent[index]!.partial,
            details: [
              { label: copyPt.blocksDueInMonth, cents: row.expectedCents },
              ...(row.hasExpenses
                ? [{ label: copyPt.blocksExpensesPaid, cents: row.paidCents }]
                : []),
            ],
          };
        })}
        shape="line"
        today={through}
        tone="received"
        withSpent
      />
    </Block>
  );
}

/** The month's money on the Início: what came in, what is due and what was paid out. */
export function monthMoneyBlock(money: Read<MoneySeries>): Placed {
  const series = money.data;
  if (!series) return unsettled(MONTH_MONEY, money);
  const rows = moneyMonths(series);
  if (rows.length === 0) return receiptsBlock(money, HOME_MONTHS);
  return {
    id: MONTH_MONEY.id,
    card: <MonthMoney busy={money.busy} rows={rows} series={series} />,
  };
}

function Result({ series, rows, busy, since }: Drawn): ReactElement {
  const total = closedTotal(rows, resultCents);
  const current = rows.at(-1)!;
  const soFar = resultCents(current);
  const before = resultCents({ ...series.previous, partial: false });
  const points = splitPartial(rows, resultCents);
  return (
    <Block
      actions={<CatalogExportButton header request={resultExport(rangeOf(rows))} stale={busy} />}
      busy={busy}
      figures={
        <>
          <Figure
            format={reais}
            label={formatMessage(copyPt.blocksClosedMonths, total.months)}
            lead
            tone={total.cents < 0 ? "negative" : undefined}
            value={total.cents}
          />
          {soFar === null ? null : (
            <Figure
              format={reais}
              detail={
                before === null
                  ? null
                  : formatMessage(
                      copyPt.blocksSameDaysWere,
                      dayMonth(series.previousThrough),
                      reais(before),
                    )
              }
              label={formatMessage(copyPt.blocksMonthUntil, dayMonth(series.through))}
              value={soFar}
            />
          )}
        </>
      }
      meta={RESULT}
      since={since}
      note={copyPt.blocksOnlyRecordedExpenses}
    >
      <MonthChart
        label={RESULT.title}
        labels={{ value: RESULT.title }}
        rows={points.map((point, index) => {
          const row = rows[index]!;
          return {
            ...point,
            missing: copyPt.blocksExpensesNotRecorded,
            details: [
              { label: copyPt.received, cents: row.receivedCents },
              ...(row.hasExpenses ? [{ label: copyPt.paid, cents: row.paidCents }] : []),
            ],
          };
        })}
        shape="balance"
        today={series.through}
        tone="received"
      />
    </Block>
  );
}

/** Without any expense recorded, receipts alone would pass for profit: one line says what is missing. */
export function resultBlock(money: Read<MoneySeries>, period: PeriodMonths): Placed {
  const series = money.data;
  if (!series) return unsettled(RESULT, money);
  const rows = moneyMonths(series);
  if (!rows.some((row) => row.hasExpenses))
    return {
      id: RESULT.id,
      quiet: {
        id: RESULT.id,
        text: copyPt.blocksNoExpenses,
        action: copyPt.blocksRecordExpenses,
        href: "/despesas",
      },
    };
  return {
    id: RESULT.id,
    card: <Result busy={money.busy} rows={rows} series={series} since={sinceOf(rows, period)} />,
  };
}

function Expenses({ series, rows, busy, since }: Drawn): ReactElement {
  const { current, previous, previousThrough, through } = series;
  const total = closedTotal(rows, paidCents);
  return (
    <Block
      actions={
        <CatalogExportButton header request={monthlyExpensesExport(rangeOf(rows))} stale={busy} />
      }
      busy={busy}
      figures={
        <>
          {/* Nothing recorded this month is unknown: no zero, and no fall against the last one. */}
          {current.hasExpenses ? (
            <Figure
              detail={
                <SameDays
                  current={current.paidCents}
                  previous={paidCents({ ...previous, partial: false })}
                  until={previousThrough}
                />
              }
              format={reais}
              label={formatMessage(copyPt.blocksPaidUntil, dayMonth(through))}
              lead
              value={current.paidCents}
            />
          ) : null}
          {total.months > 0 ? (
            <Figure
              format={reais}
              label={copyPt.blocksMonthlyAverage}
              lead={!current.hasExpenses}
              value={total.cents / total.months}
            />
          ) : null}
        </>
      }
      href="/despesas"
      legend={
        <Legend
          items={[
            { label: copyPt.paid, mark: "column", tone: "spent" },
            { label: copyPt.blocksMonthInProgress, mark: "pale", tone: "spent" },
          ]}
        />
      }
      meta={EXPENSES}
      note={current.hasExpenses ? undefined : copyPt.blocksNoExpensesThisMonth}
      since={since}
    >
      <MonthChart
        label={EXPENSES.title}
        labels={{ value: copyPt.paid }}
        rows={splitPartial(rows, paidCents).map((point) => ({
          ...point,
          missing: copyPt.blocksExpensesNotRecorded,
        }))}
        shape="columns"
        today={through}
        tone="spent"
      />
    </Block>
  );
}

/** Left out without expenses: the result block already says so, once. */
export function expensesBlock(money: Read<MoneySeries>, period: PeriodMonths): Placed {
  const series = money.data;
  if (!series) return unsettled(EXPENSES, money);
  const rows = moneyMonths(series);
  if (!rows.some((row) => row.hasExpenses)) return null;
  return {
    id: EXPENSES.id,
    card: <Expenses busy={money.busy} rows={rows} series={series} since={sinceOf(rows, period)} />,
  };
}
