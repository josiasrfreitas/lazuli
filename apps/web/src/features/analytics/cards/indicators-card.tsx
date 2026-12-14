"use client";

import copyPt from "../../../i18n/pt";
import { formatMessage } from "../../../i18n/format-message";
import { cn } from "@lazuli/ui/lib/utils";
import { Users } from "lucide-react";
import type { ReactElement } from "react";

import { trpc } from "~/lib/trpc";
import { CatalogExportButton } from "~/components/catalog-export-button";

import motion from "../../catalog-blocks/motion.module.css";
import { demoIndicators } from "../../pedagogical-analytics/demo";
import { numberLabel, type Indicators, type Period } from "../../pedagogical-analytics/model";
import { cardMeta } from "../card-catalog";
import { CardEmpty, CardFailed, CardFrame, CardLoading, CardNote, Stat } from "../card-frame";
import type { AnalyticsCardProps } from "../card-props";
import styles from "../cards.module.css";
import { Meter } from "../meter";
import { useCardSemester } from "./semester";
import { SemesterPending } from "./semester-pending";

/*
 * Every indicator of the semester by age band at once (the Indicadores subject shows one indicator
 * across groups at a time). Values and their coverage come from the same read as the subject,
 * `dashboard.pedagogicalIndicators` grouped by age; a value without base says so in words, with
 * how many students it would need. When the semester has students but none of attendance,
 * grades or score yet, the card says that instead of drawing an empty table.
 */

const card = cardMeta("pedagogico.indicadores")!;
type Group = Indicators["groups"][number];
type Measure = "score" | "attendance" | "grades";
const MEASURES: readonly Measure[] = ["score", "attendance", "grades"];
const PERCENT = 100;

const integer = (value: number): string => Math.round(value).toLocaleString("pt-BR");

/** Whether no group has any value of attendance, grades or score: students, but no records. */
export function withoutRecords(groups: readonly Group[]): boolean {
  return groups.every((group) => MEASURES.every((measure) => group[measure].value === null));
}

function MeasureCell({ group, measure }: { group: Group; measure: Measure }): ReactElement {
  const { value, covered } = group[measure];
  const coverage = formatMessage(copyPt.analyticsCardCoverage, covered, group.base);
  if (value === null)
    return (
      <td>
        <span className={styles.missing}>{copyPt.analyticsCardNoRecords}</span>
        <small>{coverage}</small>
      </td>
    );
  return (
    <td>
      <strong>
        {numberLabel(value)}
        {measure === "attendance" ? "%" : ""}
      </strong>
      <Meter tone={measure === "attendance" ? "success" : "info"} value={value / PERCENT} />
      <small>{coverage}</small>
    </td>
  );
}

function BandTable({ groups }: { groups: readonly Group[] }): ReactElement {
  return (
    <div className={styles.tableWrap}>
      <table className={cn(styles.table, motion.rows)}>
        <thead>
          <tr>
            <th scope="col">{copyPt.ageRange}</th>
            <th scope="col">{copyPt.students}</th>
            <th scope="col">Score</th>
            <th scope="col">{copyPt.attendance}</th>
            <th scope="col">{copyPt.grades}</th>
            <th scope="col">{copyPt.incidents}</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((group) => (
            <tr key={group.id}>
              <th scope="row">{group.label}</th>
              <td>
                <strong>{integer(group.base)}</strong>
              </td>
              {MEASURES.map((measure) => (
                <MeasureCell group={group} key={measure} measure={measure} />
              ))}
              <td>
                <strong>{integer(group.occurrences.value ?? 0)}</strong>
                <small>
                  {formatMessage(
                    copyPt.analyticsCardCoverage,
                    group.occurrences.covered,
                    group.base,
                  )}
                </small>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The students per age band, when there is nothing else to show yet. */
function BandShares({ groups, total }: { groups: readonly Group[]; total: number }): ReactElement {
  return (
    <ul className={styles.ranks}>
      {groups.map((group) => (
        <li key={group.id}>
          <span title={group.label}>{group.label}</span>
          <strong>{integer(group.base)}</strong>
          <Meter tone="muted" value={total ? group.base / total : 0} />
        </li>
      ))}
    </ul>
  );
}

/** The card's body for a semester's groups; exported for the volume laboratory. */
export function IndicatorsView({
  groups,
  semester,
}: {
  groups: readonly Group[];
  semester: string;
}): ReactElement {
  const total = groups.reduce((sum, group) => sum + group.base, 0);
  if (groups.length === 0 || total === 0)
    return (
      <CardEmpty
        description={copyPt.analyticsCardIndicatorsEmptyDescription}
        icon={<Users aria-hidden="true" />}
        title={formatMessage(copyPt.analyticsCardNoStudentsIn, semester)}
      />
    );
  const sum = (pick: (group: Group) => number): number =>
    groups.reduce((count, group) => count + pick(group), 0);
  const stats = (
    <dl className={styles.stats}>
      <Stat format={integer} label={copyPt.analyticsStudentsThisSemester} lead value={total} />
      <Stat
        detail={formatMessage(copyPt.analyticsCardOfStudents, total)}
        format={integer}
        label={copyPt.analyticsCardWithAttendance}
        value={sum((group) => group.attendance.covered)}
      />
      <Stat
        detail={formatMessage(copyPt.analyticsCardOfStudents, total)}
        format={integer}
        label={copyPt.analyticsCardWithGrades}
        value={sum((group) => group.grades.covered)}
      />
      <Stat
        format={integer}
        label={copyPt.analyticsCardIncidentsRecorded}
        value={sum((group) => group.occurrences.value ?? 0)}
      />
    </dl>
  );
  if (withoutRecords(groups))
    return (
      <>
        {stats}
        <CardNote>
          <strong>{formatMessage(copyPt.analyticsCardStudentsNoRecordsLead, total)}</strong>{" "}
          {copyPt.analyticsCardStudentsNoRecordsBody}
        </CardNote>
        <BandShares groups={groups} total={total} />
      </>
    );
  return (
    <>
      {stats}
      <BandTable groups={groups} />
    </>
  );
}

function Body({ semester, demo }: { semester: Period; demo: boolean }): ReactElement {
  const query = trpc.dashboard.pedagogicalIndicators.useQuery(
    { periodId: semester.id, group: "age" },
    { enabled: !demo },
  );
  const data = demo ? demoIndicators("age", semester) : query.data;
  const actions = demo ? null : (
    <CatalogExportButton
      header
      request={{
        key: "indicadores_pedagogicos",
        input: { period: { semester: semester.period }, groupBy: ["faixa_etaria"] },
        title: card.title,
        chart: null,
      }}
    />
  );
  return (
    <CardFrame
      actions={data ? actions : null}
      busy={query.isFetching}
      card={card}
      period={semester.period}
    >
      {data ? (
        <IndicatorsView groups={data.groups} semester={semester.period} />
      ) : query.isError ? (
        <CardFailed retry={() => void query.refetch()} />
      ) : (
        <CardLoading />
      )}
    </CardFrame>
  );
}

export function IndicatorsCard({ period }: AnalyticsCardProps): ReactElement {
  const semester = useCardSemester(period);
  if (semester.state === "ready") return <Body demo={period.demo} semester={semester.semester} />;
  return <SemesterPending card={card} state={semester} />;
}
