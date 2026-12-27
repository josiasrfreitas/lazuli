"use client";

import type { RouterOutputs } from "@lazuli/api";
import Link from "next/link";
import type { ReactElement } from "react";

import { CatalogExportButton } from "~/components/catalog-export-button";
import { trpc } from "~/lib/trpc";

import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { agingExport, expenseCategoriesExport, largestOverdueExport } from "../exports";
import styles from "./blocks.module.css";
import { Block, Figure, PartFailed, type Placed } from "./block";
import { CATEGORIES, OVERDUE, DEBTORS } from "./metas";
import { Donut } from "./charts/donut";
import { RankBars, type BarTone } from "./charts/rank-bars";
import { reais } from "./format";
import { debtors, overdueDates, topWithRest, type MonthRange } from "./money-model";
import { payablesOf, unsettled } from "./money-blocks";
import { partOf, readOf, useWhole, type Part } from "./use-money";

/*
 * Where the money goes and what is owed, drawn: expenses by category and supplier over the
 * period as a ring, and what students owe by age and by payer.
 */

const SUPPLIER_ROWS = 3;
const DEBTOR_ROWS = 5;
const REST = "rest";
const UNNAMED = "Sem categoria";

/** The largest categories in order of size, then what is left of them in grey. */
const SLICE_COLORS = [
  "var(--chart-2)",
  "var(--chart-1)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
];
const REST_COLOR = "color-mix(in oklab, var(--muted-foreground) 55%, transparent)";

type Supplier = RouterOutputs["finance"]["largestExpenses"][number];

function Suppliers({ rows, list }: { rows: readonly Supplier[]; list: string }): ReactElement {
  return (
    <div className={styles.detail}>
      <h3>{copyPt.blocksSuppliers}</h3>
      <ul>
        {rows.slice(0, SUPPLIER_ROWS).map((row) => (
          <li key={`${row.supplier}-${row.category}`}>
            <span>
              {row.category === UNNAMED ? (
                row.supplier
              ) : (
                <Link
                  href={`${list}&fornecedor=${encodeURIComponent(row.supplier)}&motivo=${encodeURIComponent(row.category)}`}
                >
                  {row.supplier}
                </Link>
              )}
              {/* One supplier may serve two categories: each line is one of them. */}
              <small>{row.category}</small>
            </span>
            <strong>{reais(row.dueCents)}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

type Expenses = {
  range: MonthRange;
  categories: RouterOutputs["finance"]["expenseCategories"];
  /** Undefined when this read failed: the detail says so, and has its own retry. */
  suppliers: readonly Supplier[] | undefined;
};
const sameExpenses = (left: Expenses, right: Expenses): boolean =>
  left.categories === right.categories &&
  left.suppliers === right.suppliers &&
  left.range.from === right.range.from &&
  left.range.to === right.range.to;

/** Where the money goes: the categories as a ring, the largest suppliers as its detail. */
export function useCategoriesBlock(range: MonthRange, enabled: boolean): Placed {
  const query = trpc.finance.expenseCategories.useQuery(range, { enabled });
  const suppliers = trpc.finance.largestExpenses.useQuery(range, { enabled });
  const part = partOf(suppliers);
  const { shown, busy } = useWhole<Expenses>(
    query.data && part.settled
      ? { range, categories: query.data, suppliers: suppliers.data }
      : null,
    sameExpenses,
  );
  if (!enabled) return null;
  const read = readOf(query);
  if (!shown || read.failed) return unsettled(CATEGORIES, read);
  if (shown.categories.length === 0) return null;
  return { id: CATEGORIES.id, card: <Categories busy={busy} part={part} shown={shown} /> };
}

function Categories({
  shown,
  busy,
  part,
}: {
  shown: Expenses;
  busy: boolean;
  part: Part;
}): ReactElement {
  const { range, categories, suppliers } = shown;
  const rows = topWithRest(
    categories.map((row) => ({ key: row.category, label: row.category, cents: row.dueCents })),
    { limit: SLICE_COLORS.length + 1, rest: copyPt.blocksOtherCategories },
  );
  // The links carry the period of the amounts on screen, not the one still on its way.
  const list = payablesOf(range);
  return (
    <Block
      actions={<CatalogExportButton header request={expenseCategoriesExport(range)} stale={busy} />}
      busy={busy}
      href={list}
      meta={CATEGORIES}
    >
      <Donut
        format={reais}
        label={CATEGORIES.title}
        size="large"
        slices={rows.map((row, index) => ({
          key: row.key,
          label: row.label,
          value: row.cents,
          color: row.key === REST ? REST_COLOR : (SLICE_COLORS[index] ?? REST_COLOR),
          href:
            row.key === REST || row.key === UNNAMED
              ? undefined
              : `${list}&motivo=${encodeURIComponent(row.key)}`,
        }))}
        total={rows.reduce((sum, row) => sum + row.cents, 0)}
        unit={copyPt.overThePeriod}
      />
      {suppliers ? null : <PartFailed part={part} text={copyPt.blocksSuppliersFailed} />}
      {suppliers && suppliers.length > 0 ? <Suppliers list={list} rows={suppliers} /> : null}
    </Block>
  );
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
  if (!query.data)
    return unsettled(
      compact ? { ...OVERDUE, shape: { ...OVERDUE.shape, exports: false } } : OVERDUE,
      readOf(query),
    );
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
            <CatalogExportButton header request={agingExport()} stale={query.isPlaceholderData} />
          )
        }
        busy={query.isPlaceholderData}
        figures={
          <>
            <Figure format={reais} label={copyPt.blocksOverdueBooked} lead value={overdueCents} />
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
          <CatalogExportButton
            header
            request={largestOverdueExport(DEBTOR_ROWS)}
            stale={query.isPlaceholderData}
          />
        }
        busy={query.isPlaceholderData}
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
            href: `${OVERDUE_LIST}&pagador=${payer.id}`,
          }))}
        />
      </Block>
    ),
  };
}
