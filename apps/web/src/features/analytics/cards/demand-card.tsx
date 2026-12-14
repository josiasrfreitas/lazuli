"use client";

import copyPt from "../../../i18n/pt";
import { formatMessage } from "../../../i18n/format-message";
import { ListOrdered } from "lucide-react";
import Link from "next/link";
import { cn } from "@lazuli/ui/lib/utils";
import type { ReactElement } from "react";

import { trpc } from "~/lib/trpc";
import { CatalogExportButton } from "~/components/catalog-export-button";

import { demoDemand } from "../../pedagogical-analytics/demo";
import type { Demand, Period } from "../../pedagogical-analytics/model";
import { cardMeta, type CardSize } from "../card-catalog";
import { demandExport } from "../exports";
import { CardEmpty, CardFrame, CardResult, Stat, integer } from "../card-frame";
import type { AnalyticsCardProps } from "../card-props";
import styles from "../cards.module.css";
import { Meter } from "../meter";
import { useCardSemester } from "./semester";
import { SemesterPending } from "./semester-pending";

/*
 * The regular waiting list and PPT admissions of the semester, with the stages that hold most of
 * them (the Espera e PPT subject shows one stage at a time). Same read as the subject,
 * `dashboard.pedagogicalDemand`. A stage counts when anyone waits in it: in the regular queue, for
 * PPT or with the class format still to be defined. A long list of stages stops at a fixed number
 * of rows and links to the subject, which lists every stage, in the same semester and mode.
 */

const card = cardMeta("pedagogico.espera")!;
const ROWS: Record<CardSize, number> = { normal: 5, wide: 10 };

type Row = Pick<Demand, "id" | "label" | "waiting" | "unspecified" | "ppt">;

/** Everyone waiting in a stage: regular queue, PPT and format to be defined. */
export function stageDemand(row: Row): number {
  return row.waiting + row.ppt + row.unspecified;
}

/** The stages with anyone waiting, the largest first. */
export function activeStages(rows: readonly Row[]): Row[] {
  return rows
    .filter((row) => stageDemand(row) > 0)
    .toSorted((left, right) => stageDemand(right) - stageDemand(left));
}

function stageCounts(row: Row): string {
  return row.unspecified > 0
    ? formatMessage(
        copyPt.analyticsCardQueuePptUndefined,
        integer(row.waiting),
        integer(row.ppt),
        integer(row.unspecified),
      )
    : formatMessage(copyPt.analyticsCardQueueAndPpt, integer(row.waiting), integer(row.ppt));
}

/** The Espera e PPT subject in the card's semester, inside the demonstration when the card is. */
export function demandDetailHref({ periodId, demo }: { periodId: string; demo: boolean }): string {
  const search = new URLSearchParams({ modulo: "pedagogico", secao: "espera", periodo: periodId });
  if (demo) search.set("demo", "1");
  return `/analytics?${search.toString()}`;
}

export function DemandView({
  rows,
  semester,
  size,
  detail,
}: {
  rows: readonly Row[];
  semester: string;
  size: CardSize;
  /** Where the full list of stages is; without it the count of the rest is plain text. */
  detail?: string | undefined;
}): ReactElement {
  const active = activeStages(rows);
  if (active.length === 0)
    return (
      <CardEmpty
        description={copyPt.analyticsCardDemandEmptyDescription}
        icon={<ListOrdered aria-hidden="true" />}
        title={formatMessage(copyPt.analyticsCardDemandEmptyTitle, semester)}
      />
    );
  const sum = (pick: (row: Row) => number): number =>
    rows.reduce((count, row) => count + pick(row), 0);
  const max = Math.max(1, ...active.map((row) => stageDemand(row)));
  const shown = active.slice(0, ROWS[size]);
  const rest = active.length - shown.length;
  return (
    <div className={styles.fill}>
      <dl className={styles.stats}>
        <Stat
          format={integer}
          label={copyPt.analyticsWaitingForARegularClass}
          lead
          value={sum((row) => row.waiting)}
        />
        <Stat format={integer} label={copyPt.pptEntries} value={sum((row) => row.ppt)} />
        <Stat
          format={integer}
          label={copyPt.formatToBeDefined2}
          value={sum((row) => row.unspecified)}
        />
      </dl>
      <ul
        aria-label={copyPt.analyticsCardStagesWithDemand}
        className={cn(styles.ranks, styles.grows, size === "wide" && styles.ranksColumns)}
      >
        {shown.map((row) => (
          <li key={row.id}>
            <span title={row.label}>{row.label}</span>
            <strong>{stageCounts(row)}</strong>
            <Meter tone="regular" value={stageDemand(row) / max} />
          </li>
        ))}
      </ul>
      {rest > 0 && (
        <p className={styles.more}>
          {detail ? (
            <Link href={detail} scroll={false}>
              {formatMessage(copyPt.analyticsCardMoreStages, integer(rest))}
            </Link>
          ) : (
            formatMessage(copyPt.analyticsCardMoreStages, integer(rest))
          )}
        </p>
      )}
    </div>
  );
}

function Body({
  semester,
  demo,
  size,
  chosen,
}: {
  semester: Period;
  demo: boolean;
  size: CardSize;
  /** The semester named in the export: null for the current one. */
  chosen: string | null;
}): ReactElement {
  const query = trpc.dashboard.pedagogicalDemand.useQuery(
    { periodId: semester.id },
    { enabled: !demo },
  );
  const rows = demo ? demoDemand(semester) : query.data?.rows;
  const detail = demandDetailHref({ periodId: semester.id, demo });
  return (
    <CardFrame
      actions={
        rows && !demo ? (
          <CatalogExportButton
            header
            request={demandExport(chosen)}
            stale={query.isError || query.isPlaceholderData}
          />
        ) : null
      }
      busy={query.isFetching}
      card={card}
      footer={
        <Link href={detail} scroll={false}>
          {copyPt.analyticsCardOpenDemand}
        </Link>
      }
      period={semester.period}
    >
      <CardResult failed={query.isError} retry={() => void query.refetch()}>
        {rows && <DemandView detail={detail} rows={rows} semester={semester.period} size={size} />}
      </CardResult>
    </CardFrame>
  );
}

export function DemandCard({ period, size }: AnalyticsCardProps): ReactElement {
  const semester = useCardSemester(period);
  if (semester.state === "ready")
    return (
      <Body
        chosen={period.semester ? semester.semester.period : null}
        demo={period.demo}
        semester={semester.semester}
        size={size}
      />
    );
  return <SemesterPending card={card} state={semester} />;
}
