"use client";

import copyPt from "../../../i18n/pt";
import { formatMessage } from "../../../i18n/format-message";
import { ListOrdered } from "lucide-react";
import Link from "next/link";
import type { ReactElement } from "react";

import { trpc } from "~/lib/trpc";
import { CatalogExportButton } from "~/components/catalog-export-button";

import { demoDemand } from "../../pedagogical-analytics/demo";
import type { Demand, Period } from "../../pedagogical-analytics/model";
import { cardMeta, type CardSize } from "../card-catalog";
import { CardEmpty, CardFailed, CardFrame, CardLoading, Stat } from "../card-frame";
import type { AnalyticsCardProps } from "../card-props";
import styles from "../cards.module.css";
import { Meter } from "../meter";
import { useCardSemester } from "./semester";
import { SemesterPending } from "./semester-pending";

/*
 * The regular waiting list and PPT admissions of the semester, with the stages that hold most of
 * them (the Espera e PPT subject shows one stage at a time). Same read as the subject,
 * `dashboard.pedagogicalDemand`. A long list of stages stops at a fixed number of rows and says
 * how many more there are, with a link to the subject.
 */

const card = cardMeta("pedagogico.espera")!;
const ROWS: Record<CardSize, number> = { normal: 5, wide: 8 };
const integer = (value: number): string => Math.round(value).toLocaleString("pt-BR");

type Row = Pick<Demand, "id" | "label" | "waiting" | "unspecified" | "ppt">;

export function DemandView({
  rows,
  semester,
  size,
}: {
  rows: readonly Row[];
  semester: string;
  size: CardSize;
}): ReactElement {
  const active = rows
    .filter((row) => row.waiting + row.ppt > 0)
    .toSorted((left, right) => right.waiting + right.ppt - (left.waiting + left.ppt));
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
  const max = Math.max(1, ...active.map((row) => row.waiting + row.ppt));
  const shown = active.slice(0, ROWS[size]);
  const rest = active.length - shown.length;
  return (
    <>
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
          label={copyPt.analyticsCardModeToDefine}
          value={sum((row) => row.unspecified)}
        />
      </dl>
      <ul aria-label={copyPt.analyticsCardStagesWithDemand} className={styles.ranks}>
        {shown.map((row) => (
          <li key={row.id}>
            <span title={row.label}>{row.label}</span>
            <strong>{formatMessage(copyPt.analyticsCardQueueAndPpt, row.waiting, row.ppt)}</strong>
            <Meter tone="regular" value={(row.waiting + row.ppt) / max} />
          </li>
        ))}
      </ul>
      {rest > 0 && (
        <p className={styles.more}>{formatMessage(copyPt.analyticsCardMoreStages, rest)}</p>
      )}
    </>
  );
}

function Body({
  semester,
  demo,
  size,
}: {
  semester: Period;
  demo: boolean;
  size: CardSize;
}): ReactElement {
  const query = trpc.dashboard.pedagogicalDemand.useQuery(
    { periodId: semester.id },
    { enabled: !demo },
  );
  const rows = demo ? demoDemand(semester) : query.data?.rows;
  return (
    <CardFrame
      actions={
        rows && !demo ? (
          <CatalogExportButton
            header
            request={{
              key: "demanda_por_estagio",
              input: { period: { semester: semester.period } },
              title: card.title,
              chart: null,
            }}
          />
        ) : null
      }
      busy={query.isFetching}
      card={card}
      footer={
        <Link href="/analytics?modulo=pedagogico&secao=espera" scroll={false}>
          {copyPt.analyticsCardOpenDemand}
        </Link>
      }
      period={semester.period}
    >
      {rows ? (
        <DemandView rows={rows} semester={semester.period} size={size} />
      ) : query.isError ? (
        <CardFailed retry={() => void query.refetch()} />
      ) : (
        <CardLoading />
      )}
    </CardFrame>
  );
}

export function DemandCard({ period, size }: AnalyticsCardProps): ReactElement {
  const semester = useCardSemester(period);
  if (semester.state === "ready")
    return <Body demo={period.demo} semester={semester.semester} size={size} />;
  return <SemesterPending card={card} state={semester} />;
}
