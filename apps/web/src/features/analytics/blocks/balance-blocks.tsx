"use client";

import { keepPreviousData } from "@tanstack/react-query";

import { CatalogExportButton } from "~/components/catalog-export-button";
import { trpc } from "~/lib/trpc";

import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import {
  agingExport,
  expenseCategoriesExport,
  largestExpensesExport,
  largestOverdueExport,
  payablesExport,
} from "../exports";
import { Block, Figure, type Placed } from "./block";
import { RankBars, type BarTone } from "./charts/rank-bars";
import { reais, share } from "./format";
import { debtors, overdueDates, topWithRest, type MonthRange } from "./money-model";
import { payablesOf, unsettled } from "./money-blocks";
import { readOf } from "./use-money";

/*
 * Where the money goes and what is owed, as ranked bars: expenses by category and supplier over
 * the period, what is to be paid by due date, and what students owe by age and by payer.
 */

const CATEGORY_ROWS = 7;
const SUPPLIER_ROWS = 6;
const DEBTOR_ROWS = 5;
const PERCENT = 100;
const UNNAMED = "Sem categoria";

const CATEGORIES = {
  id: "categorias",
  title: copyPt.blocksCategories,
  caption: copyPt.blocksCategoriesCaption,
};
const SUPPLIERS = {
  id: "fornecedores",
  title: copyPt.blocksSuppliers,
  caption: copyPt.blocksSuppliersCaption,
};
const PAYABLES = {
  id: "a-pagar",
  title: copyPt.blocksPayables,
  caption: copyPt.blocksPayablesCaption,
};
const OVERDUE = {
  id: "vencido",
  title: copyPt.blocksOverdue,
  caption: copyPt.blocksOverdueCaption,
};
const DEBTORS = {
  id: "maiores-saldos",
  title: copyPt.blocksDebtors,
  caption: copyPt.blocksDebtorsCaption,
};

export function useCategoriesBlock(range: MonthRange, enabled: boolean): Placed {
  const query = trpc.finance.expenseCategories.useQuery(range, {
    enabled,
    placeholderData: keepPreviousData,
  });
  if (!enabled) return null;
  if (!query.data) return unsettled(CATEGORIES, readOf(query));
  if (query.data.length === 0) return null;
  const shares = new Map(query.data.map((row) => [row.category, row.share / PERCENT]));
  const rows = topWithRest(
    query.data.map((row) => ({ key: row.category, label: row.category, cents: row.dueCents })),
    { limit: CATEGORY_ROWS, rest: copyPt.blocksOtherCategories },
  );
  const list = payablesOf(range);
  return {
    id: CATEGORIES.id,
    card: (
      <Block
        actions={
          <CatalogExportButton
            header
            request={expenseCategoriesExport(range)}
            stale={query.isFetching}
          />
        }
        busy={query.isFetching}
        href={list}
        meta={CATEGORIES}
      >
        <RankBars
          label={CATEGORIES.title}
          rows={rows.map((row) => {
            const part = shares.get(row.key);
            const listed = part !== undefined && row.key !== UNNAMED;
            return {
              key: row.key,
              label: row.label,
              detail: part === undefined ? undefined : share(part),
              size: row.cents,
              value: reais(row.cents),
              tone: row.key === "rest" ? "quiet" : "spent",
              href: listed ? `${list}&motivo=${encodeURIComponent(row.key)}` : undefined,
            };
          })}
        />
      </Block>
    ),
  };
}

export function useSuppliersBlock(range: MonthRange, enabled: boolean): Placed {
  const query = trpc.finance.largestExpenses.useQuery(range, {
    enabled,
    placeholderData: keepPreviousData,
  });
  if (!enabled) return null;
  if (!query.data) return unsettled(SUPPLIERS, readOf(query));
  if (query.data.length === 0) return null;
  const list = payablesOf(range);
  return {
    id: SUPPLIERS.id,
    card: (
      <Block
        actions={
          <CatalogExportButton
            header
            request={largestExpensesExport(range)}
            stale={query.isFetching}
          />
        }
        busy={query.isFetching}
        href={list}
        meta={SUPPLIERS}
      >
        <RankBars
          label={SUPPLIERS.title}
          rows={query.data.slice(0, SUPPLIER_ROWS).map((row) => ({
            key: `${row.supplier}-${row.category}`,
            label: row.supplier,
            detail: row.category,
            size: row.dueCents,
            value: reais(row.dueCents),
            tone: "spent",
            href:
              row.category === UNNAMED
                ? undefined
                : `${list}&fornecedor=${encodeURIComponent(row.supplier)}&motivo=${encodeURIComponent(row.category)}`,
          }))}
        />
      </Block>
    ),
  };
}

const LATE = /em atraso$/u;

/** The bands of `payablesPosition` overlap (30 days hold the first 7): here each stands apart. */
export function payableBands(rows: readonly { band: string; openCents: number }[]): {
  late: number;
  today: number;
  week: number;
  month: number;
} {
  const of = (band: string): number => rows.find((row) => row.band === band)?.openCents ?? 0;
  const week = of("Próximos 7 dias");
  return {
    late: rows.filter((row) => LATE.test(row.band)).reduce((sum, row) => sum + row.openCents, 0),
    today: of("Hoje"),
    week,
    month: of("Próximos 30 dias") - week,
  };
}

export function usePayablesBlock(today: string, enabled: boolean): Placed {
  const query = trpc.finance.payablesPosition.useQuery(undefined, { enabled });
  if (!enabled) return null;
  if (!query.data) return unsettled(PAYABLES, readOf(query));
  const { late, today: now, week, month } = payableBands(query.data);
  const total = late + now + week + month;
  if (total === 0) return null;
  const until = (from: number, to: number): string => {
    const dates = overdueDates(today, { from: -to, to: -from });
    return `/parcelas-a-pagar?de=${dates.from}&ate=${dates.to}`;
  };
  const bars: { key: string; label: string; cents: number; tone: BarTone; href: string }[] = [
    {
      key: "late",
      label: copyPt.blocksLate,
      cents: late,
      tone: "band4",
      href: `/parcelas-a-pagar?ate=${overdueDates(today, { from: 1, to: null }).to}`,
    },
    { key: "today", label: copyPt.blocksToday, cents: now, tone: "spent", href: until(0, 0) },
    { key: "week", label: copyPt.blocksNext7, cents: week, tone: "spent", href: until(1, 7) },
    {
      key: "month",
      label: copyPt.blocksNext8To30,
      cents: month,
      tone: "spent",
      href: until(8, 30),
    },
  ];
  return {
    id: PAYABLES.id,
    card: (
      <Block
        actions={<CatalogExportButton header request={payablesExport()} stale={query.isFetching} />}
        busy={query.isFetching}
        figures={
          <>
            <Figure format={reais} label={copyPt.blocksToPayIn30} lead value={now + week + month} />
            {late > 0 ? (
              <Figure format={reais} label={copyPt.blocksLate} tone="negative" value={late} />
            ) : null}
          </>
        }
        href="/parcelas-a-pagar"
        meta={PAYABLES}
      >
        <RankBars
          label={PAYABLES.title}
          rows={bars.map(({ cents, ...bar }) => ({ ...bar, size: cents, value: reais(cents) }))}
        />
      </Block>
    ),
  };
}

const BANDS: readonly { tone: BarTone; from: number; to: number | null }[] = [
  { tone: "band1", from: 1, to: 30 },
  { tone: "band2", from: 31, to: 60 },
  { tone: "band3", from: 61, to: 90 },
  { tone: "band4", from: 91, to: null },
];

const OVERDUE_LIST = "/recebiveis?status=vencidas";

export function useOverdueBlock(
  today: string,
  { enabled, compact = false }: { enabled: boolean; compact?: boolean },
): Placed {
  const year = Number.parseInt(today, 10);
  const query = trpc.finance.analytics.useQuery({ year }, { enabled });
  if (!enabled) return null;
  if (!query.data) return unsettled(OVERDUE, readOf(query));
  const { aging, overdueCents, overduePayers } = query.data;
  if (overdueCents === 0)
    return {
      id: OVERDUE.id,
      quiet: {
        id: OVERDUE.id,
        text: copyPt.blocksNothingOverdue,
        action: copyPt.openReceptibles,
        href: "/recebiveis",
      },
    };
  return {
    id: OVERDUE.id,
    card: (
      <Block
        actions={
          compact ? null : (
            <CatalogExportButton header request={agingExport()} stale={query.isFetching} />
          )
        }
        busy={query.isFetching}
        figures={
          <>
            <Figure format={reais} label={copyPt.blocksOverdue} lead value={overdueCents} />
            <Figure
              format={(value) => Math.round(value).toLocaleString("pt-BR")}
              label={copyPt.blocksPayers}
              value={overduePayers}
            />
          </>
        }
        href={OVERDUE_LIST}
        meta={OVERDUE}
      >
        <RankBars
          label={OVERDUE.title}
          rows={aging.map((band, index) => {
            const { tone, from, to } = BANDS[index]!;
            const dates = overdueDates(today, { from, to });
            const start = dates.from ? `&vencimentoDe=${dates.from}` : "";
            return {
              key: band.label,
              label: band.label,
              detail: formatMessage(
                band.count === 1 ? copyPt.blocksInstallment : copyPt.formatInstallments,
                band.count,
              ),
              size: band.balanceCents,
              value: reais(band.balanceCents),
              tone,
              href: `${OVERDUE_LIST}${start}&vencimentoAte=${dates.to}`,
            };
          })}
        />
      </Block>
    ),
  };
}

export function useDebtorsBlock(today: string, enabled: boolean): Placed {
  const query = trpc.finance.overdueList.useQuery(undefined, { enabled });
  if (!enabled) return null;
  if (!query.data) return unsettled(DEBTORS, readOf(query));
  const payers = debtors(query.data.rows, today);
  if (payers.length === 0) return null;
  const shown = payers.slice(0, DEBTOR_ROWS);
  return {
    id: DEBTORS.id,
    card: (
      <Block
        actions={
          <CatalogExportButton header request={largestOverdueExport()} stale={query.isFetching} />
        }
        busy={query.isFetching}
        href={OVERDUE_LIST}
        meta={DEBTORS}
      >
        <RankBars
          label={DEBTORS.title}
          rows={shown.map((payer) => ({
            key: payer.id,
            label: payer.name,
            detail: formatMessage(
              payer.count === 1 ? copyPt.blocksDebtorOne : copyPt.blocksDebtorMany,
              payer.count,
              payer.days,
            ),
            size: payer.cents,
            value: reais(payer.cents),
            tone: "band3",
            href: `${OVERDUE_LIST}&busca=${encodeURIComponent(payer.name)}`,
          }))}
        />
      </Block>
    ),
  };
}
