"use client";

import copyPt from "../../../i18n/pt";
import { formatMessage } from "../../../i18n/format-message";
import type { RouterOutputs } from "@lazuli/api";
import { cn } from "@lazuli/ui/lib/utils";
import type { ReactElement } from "react";

import { formatBRLFromCents } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { CatalogExportButton } from "~/components/catalog-export-button";

import { positionExport } from "../exports";
import { cardMeta } from "../card-catalog";
import { CardFrame, CardResult, CardNote, Stat } from "../card-frame";
import type { AnalyticsCardProps } from "../card-props";
import styles from "../cards.module.css";
import { Meter, Split, toneClass, type Tone } from "../meter";

/*
 * Today's position of the receivables: the overdue balance of every year split by days past due,
 * and the current month's expected and received amounts. It reads
 * `finance.receivablesSnapshot`, which no screen showed before; the spreadsheet runs
 * `posicao_recebiveis`, the catalog item that mirrors it.
 */

const card = cardMeta("financeiro.posicao")!;
export type Snapshot = RouterOutputs["finance"]["receivablesSnapshot"];

const BANDS: readonly { key: keyof Snapshot["ageBuckets"]; label: string; tone: Tone }[] = [
  { key: "days1To7Cents", label: copyPt.analyticsCardDays1To7, tone: "warning" },
  { key: "days8To30Cents", label: copyPt.analyticsCardDays8To29, tone: "gold" },
  { key: "days30PlusCents", label: copyPt.analytics30DaysOrMore, tone: "danger" },
];

const percentFormat = new Intl.NumberFormat("pt-BR", { style: "percent" });
const percent = (share: number): string => percentFormat.format(share);

export function PositionView({ data }: { data: Snapshot }): ReactElement {
  const month = data.expectedThisMonthCents;
  return (
    <div className={styles.fill}>
      <dl className={styles.stats}>
        <Stat
          format={formatBRLFromCents}
          label={copyPt.overdueBalanceToday}
          lead
          value={data.overdueCents}
        />
      </dl>
      {data.overdueCents > 0 ? (
        <>
          <Split
            label={BANDS.map(
              (band) => `${band.label}: ${formatBRLFromCents(data.ageBuckets[band.key])}`,
            ).join("; ")}
            segments={BANDS.map((band) => ({
              key: band.key,
              value: data.ageBuckets[band.key],
              tone: band.tone,
            }))}
          />
          <dl className={cn(styles.legendList, styles.grows)}>
            {BANDS.map((band) => (
              <div className={toneClass(band.tone)} key={band.key}>
                <dt>{band.label}</dt>
                <dd>{formatBRLFromCents(data.ageBuckets[band.key])}</dd>
                <dd className={styles.share}>
                  {formatMessage(
                    copyPt.analyticsCardShareOfOverdue,
                    percent(data.ageBuckets[band.key] / data.overdueCents),
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <div className={styles.grows}>
          <CardNote>{copyPt.analyticsCardNothingOverdue}</CardNote>
        </div>
      )}
      <div className={styles.closing}>
        <dl className={styles.stats}>
          <Stat
            format={formatBRLFromCents}
            label={copyPt.analyticsReceivedThisMonth}
            value={data.receivedThisMonthCents}
          />
          <Stat
            format={formatBRLFromCents}
            label={copyPt.analyticsExpectedThisMonth}
            value={month}
          />
        </dl>
        {month > 0 ? (
          <Meter
            label={formatMessage(
              copyPt.formatOf3,
              formatBRLFromCents(data.receivedThisMonthCents),
              formatBRLFromCents(month),
            )}
            tone="success"
            value={data.receivedThisMonthCents / month}
          />
        ) : (
          <span className={styles.more}>{copyPt.analyticsCardNothingExpectedThisMonth}</span>
        )}
      </div>
    </div>
  );
}

export function PositionCard(_props: AnalyticsCardProps): ReactElement {
  const query = trpc.finance.receivablesSnapshot.useQuery();
  return (
    <CardFrame
      actions={
        query.data ? (
          <CatalogExportButton
            header
            request={positionExport()}
            stale={query.isError || query.isPlaceholderData}
          />
        ) : null
      }
      busy={query.isFetching}
      card={card}
      period={copyPt.analyticsAsOfToday}
    >
      <CardResult failed={query.isError} retry={() => void query.refetch()}>
        {query.data && <PositionView data={query.data} />}
      </CardResult>
    </CardFrame>
  );
}
