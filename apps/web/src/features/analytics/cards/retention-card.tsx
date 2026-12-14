"use client";

import copyPt from "../../../i18n/pt";
import { formatMessage } from "../../../i18n/format-message";
import { CalendarDays, Users } from "lucide-react";
import type { ReactElement } from "react";

import { trpc } from "~/lib/trpc";
import { CatalogExportButton } from "~/components/catalog-export-button";

import { demoToday } from "../../pedagogical-analytics/demo";
import { periodLabel, type Period, type Retention } from "../../pedagogical-analytics/model";
import { demoRetention } from "../../pedagogical-analytics/retention-demo";
import { cardMeta } from "../card-catalog";
import { CardEmpty, CardFailed, CardFrame, CardLoading, Stat } from "../card-frame";
import type { AnalyticsCardProps } from "../card-props";
import styles from "../cards.module.css";
import { Meter, Split, toneClass } from "../meter";
import { useCardSemester } from "./semester";
import { SemesterPending } from "./semester-pending";

/*
 * The semester's turn for the whole school: who stayed, who left and who has not confirmed, out of
 * the previous semester's base, and the renewals of contracts due. The Permanência subject shows
 * the same row (`dashboard.pedagogicalRetention`, whole school) with rates, history and cuts;
 * "stayed" is base − exits − unconfirmed, as the subject computes it.
 */

const card = cardMeta("pedagogico.permanencia")!;
const integer = (value: number): string => Math.round(value).toLocaleString("pt-BR");

export function RetentionView({ row, semester }: { row: Retention | undefined; semester: Period }) {
  if (!semester.previous)
    return (
      <CardEmpty
        description={copyPt.whenSchoolHasTwoSemestersRegisteredContinuedOneOther}
        icon={<CalendarDays aria-hidden="true" />}
        title={copyPt.thisComparisonNeedsADoubleSemesters}
      />
    );
  if (!row || (row.base === 0 && row.entrants === 0 && row.due === 0))
    return (
      <CardEmpty
        description={copyPt.analyticsCardRetentionEmptyDescription}
        icon={<Users aria-hidden="true" />}
        title={formatMessage(copyPt.analyticsCardRetentionEmptyTitle, semester.previous)}
      />
    );
  const stayed = Math.max(row.base - row.exited - row.pending, 0);
  return (
    <>
      <dl className={styles.stats}>
        <Stat
          detail={formatMessage(copyPt.analyticsCardStudentsIn, semester.previous)}
          format={integer}
          label={copyPt.base}
          lead
          value={row.base}
        />
        <Stat format={integer} label={copyPt.retained} value={stayed} />
        <Stat format={integer} label={copyPt.exits} value={row.exited} />
        <Stat format={integer} label={copyPt.noConfirmation} value={row.pending} />
      </dl>
      {row.base > 0 && (
        <div className={styles.cardBody}>
          <Split
            label={formatMessage(
              copyPt.analyticsCardRetentionSplit,
              stayed,
              row.exited,
              row.pending,
              row.base,
            )}
            segments={[
              { key: "stayed", value: stayed, tone: "success" },
              { key: "exited", value: row.exited, tone: "gold" },
              { key: "pending", value: row.pending, tone: "muted" },
            ]}
          />
          <dl className={styles.legend}>
            <div className={toneClass("success")}>
              <dt>{copyPt.retained}</dt>
              <dd>{integer(stayed)}</dd>
            </div>
            <div className={toneClass("gold")}>
              <dt>{copyPt.exits}</dt>
              <dd>{integer(row.exited)}</dd>
            </div>
            <div className={toneClass("muted")}>
              <dt>{copyPt.noConfirmation}</dt>
              <dd>{integer(row.pending)}</dd>
            </div>
          </dl>
        </div>
      )}
      <ul className={styles.ranks}>
        <li>
          <span>{formatMessage(copyPt.analyticsCardNewStudentsIn, semester.period)}</span>
          <strong>{integer(row.entrants)}</strong>
        </li>
        <li>
          <span>{copyPt.analyticsCardRenewals}</span>
          <strong>
            {row.due > 0
              ? formatMessage(copyPt.analyticsCardRenewedOf, row.renewed, row.due)
              : copyPt.analyticsCardNoneDue}
          </strong>
          {row.due > 0 && <Meter tone="success" value={row.renewed / row.due} />}
        </li>
      </ul>
    </>
  );
}

function Body({ semester, demo }: { semester: Period; demo: boolean }): ReactElement {
  const query = trpc.dashboard.pedagogicalRetention.useQuery(
    { group: "school", periodId: semester.id },
    { enabled: !demo && semester.previous !== null },
  );
  const rows = demo
    ? demoRetention({
        scenario: "reference",
        group: "school",
        teachers: [],
        age: "",
        cutoff: demoToday,
      })
    : query.data?.rows;
  const row = rows?.find((candidate) => candidate.id === semester.id);
  const ready = semester.previous === null || rows !== undefined;
  return (
    <CardFrame
      actions={
        rows && !demo && semester.previous ? (
          <CatalogExportButton
            header
            request={{
              key: "retencao_semestral",
              input: { period: { semester: semester.period }, groupBy: ["escola"] },
              title: card.title,
              chart: null,
            }}
          />
        ) : null
      }
      busy={query.isFetching}
      card={card}
      period={semester.previous ? periodLabel(semester) : semester.period}
    >
      {ready ? (
        <RetentionView row={row} semester={semester} />
      ) : query.isError ? (
        <CardFailed retry={() => void query.refetch()} />
      ) : (
        <CardLoading />
      )}
    </CardFrame>
  );
}

export function RetentionCard({ period }: AnalyticsCardProps): ReactElement {
  const semester = useCardSemester(period);
  if (semester.state === "ready") return <Body demo={period.demo} semester={semester.semester} />;
  return <SemesterPending card={card} state={semester} />;
}
