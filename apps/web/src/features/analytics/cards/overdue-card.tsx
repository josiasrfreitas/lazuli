"use client";

import copyPt from "../../../i18n/pt";
import { formatMessage } from "../../../i18n/format-message";
import { cn } from "@lazuli/ui/lib/utils";
import { CircleCheck } from "lucide-react";
import Link from "next/link";
import type { ReactElement } from "react";

import { formatBRLFromCents, formatDateOnlyBR } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { CatalogExportButton } from "~/components/catalog-export-button";

import motion from "../../catalog-blocks/motion.module.css";
import { ResultRefusal } from "../../catalog-blocks/result-states";
import { OLDEST_OVERDUE_ROWS, oldestOverdueExport } from "../exports";
import { cardMeta, type CardSize } from "../card-catalog";
import { CardEmpty, CardFrame, CardResult, integer } from "../card-frame";
import type { AnalyticsCardProps } from "../card-props";
import styles from "../cards.module.css";

/*
 * The installments overdue the longest today, one row each: payer, beneficiaries, due date, days
 * past due and balance. It runs `parcelas_vencidas` (mirror of `finance.overdueList`, which no
 * screen showed before) sorted by days past due; the list stops at a fixed number of rows by
 * size, and the spreadsheet brings the ten oldest, the cut the former catalog view exported.
 * Coordination reads the card too: it needs only the receivables capability.
 */

const card = cardMeta("financeiro.parcelas")!;
const ROWS: Record<CardSize, number> = { normal: 5, wide: 10 };
const CENTS = 100;
const SORT = { column: "dias_atraso", direction: "desc" } as const;

export type OverdueRow = {
  pagador: string;
  beneficiarios: string;
  vencimento: string;
  dias_atraso: number;
  saldo: number;
};

function toRow(row: Record<string, string | number | null>): OverdueRow {
  return {
    pagador: String(row.pagador ?? ""),
    beneficiarios: String(row.beneficiarios ?? ""),
    vencimento: String(row.vencimento ?? ""),
    dias_atraso: Number(row.dias_atraso ?? 0),
    saldo: Number(row.saldo ?? 0),
  };
}

export function OverdueView({ rows }: { rows: readonly OverdueRow[] }): ReactElement {
  if (rows.length === 0)
    return (
      <CardEmpty
        description={copyPt.analyticsCardNoOverdueDescription}
        icon={<CircleCheck aria-hidden="true" />}
        title={copyPt.analyticsCardNoOverdueTitle}
      />
    );
  return (
    <div className={styles.tableWrap}>
      <table className={cn(styles.table, styles.fluid, motion.rows)}>
        <thead>
          <tr>
            <th scope="col">{copyPt.payer}</th>
            <th data-column="due" scope="col">
              {copyPt.dueDate}
            </th>
            <th scope="col">{copyPt.delay}</th>
            <th scope="col">{copyPt.balance}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={`${row.pagador}-${row.vencimento}-${index}`}>
              <th scope="row">
                <span className={styles.truncate} title={row.pagador}>
                  {row.pagador}
                </span>
                {row.beneficiarios && row.beneficiarios !== row.pagador ? (
                  <small className={styles.truncate} title={row.beneficiarios}>
                    {row.beneficiarios}
                  </small>
                ) : null}
              </th>
              <td data-column="due">{formatDateOnlyBR(row.vencimento)}</td>
              <td>
                {formatMessage(copyPt.formatDays, row.dias_atraso)}
                <small data-column="due-inline">
                  {formatMessage(copyPt.analyticsCardDueOn, formatDateOnlyBR(row.vencimento))}
                </small>
              </td>
              <td>
                <strong>{formatBRLFromCents(Math.round(row.saldo * CENTS))}</strong>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function OverdueCard({ size }: AnalyticsCardProps): ReactElement {
  const query = trpc.catalog.run.useQuery({
    key: "parcelas_vencidas",
    input: { sort: SORT, limit: ROWS[size] },
  });
  const download = oldestOverdueExport();
  const result = query.data;
  return (
    <CardFrame
      actions={
        result?.status === "ok" && result.rows.length > 0 ? (
          <CatalogExportButton
            header
            label={formatMessage(copyPt.analyticsCardDownloadOldest, integer(OLDEST_OVERDUE_ROWS))}
            request={download}
            stale={query.isError || query.isPlaceholderData}
          />
        ) : null
      }
      busy={query.isFetching}
      card={card}
      footer={<Link href="/recebiveis?status=vencidas">{copyPt.analyticsCardOpenOverdue}</Link>}
      period={copyPt.analyticsAsOfToday}
    >
      <CardResult failed={query.isError} retry={() => void query.refetch()}>
        {result?.status === "ok" ? (
          <OverdueView rows={result.rows.map(toRow)} />
        ) : (
          result && <ResultRefusal result={result} />
        )}
      </CardResult>
    </CardFrame>
  );
}
