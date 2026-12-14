"use client";

import copyPt from "../../../i18n/pt";
import { formatMessage } from "../../../i18n/format-message";
import { CalendarDays, Users } from "lucide-react";
import { cn } from "@lazuli/ui/lib/utils";
import type { ReactElement } from "react";

import { trpc } from "~/lib/trpc";
import { CatalogExportButton } from "~/components/catalog-export-button";

import { demoToday } from "../../pedagogical-analytics/demo";
import { periodLabel, type Period, type Retention } from "../../pedagogical-analytics/model";
import { demoRetention, type Scenario } from "../../pedagogical-analytics/retention-demo";
import { cardMeta } from "../card-catalog";
import { retentionExport } from "../exports";
import { CardEmpty, CardFrame, CardResult, Stat, integer } from "../card-frame";
import type { AnalyticsCardProps } from "../card-props";
import styles from "../cards.module.css";
import { Meter, Split, toneClass, type Tone } from "../meter";
import { useCardSemester } from "./semester";
import { SemesterPending } from "./semester-pending";

/*
 * The semester's turn for the whole school: who stayed, who left and who has not confirmed, out of
 * the previous semester's base, and the renewals of contracts due. The Permanência subject shows
 * the same row (`dashboard.pedagogicalRetention`, whole school) with rates, history and cuts;
 * "stayed" is base − exits − unconfirmed, as the subject computes it.
 */

const card = cardMeta("pedagogico.permanencia")!;

/** Who stayed, left or has not confirmed, out of the previous semester's students. */
function Outcome({ row, stayed }: { row: Retention; stayed: number }): ReactElement {
  const parts: { key: string; label: string; value: number; tone: Tone }[] = [
    { key: "stayed", label: copyPt.retained, value: stayed, tone: "success" },
    { key: "exited", label: copyPt.exits, value: row.exited, tone: "gold" },
    { key: "pending", label: copyPt.noConfirmation, value: row.pending, tone: "muted" },
  ];
  return (
    <>
      <Split
        label={formatMessage(
          copyPt.analyticsCardRetentionSplit,
          integer(stayed),
          integer(row.exited),
          integer(row.pending),
          integer(row.base),
        )}
        segments={parts}
      />
      <dl className={cn(styles.legendList, styles.grows)}>
        {parts.map((part) => (
          <div className={toneClass(part.tone)} key={part.key}>
            <dt>{part.label}</dt>
            <dd>{integer(part.value)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function Arrivals({ row, semester }: { row: Retention; semester: Period }): ReactElement {
  return (
    <ul className={cn(styles.ranks, styles.closing)}>
      <li>
        <span>{formatMessage(copyPt.analyticsCardNewStudentsIn, semester.period)}</span>
        <strong>{integer(row.entrants)}</strong>
      </li>
      <li>
        <span>{copyPt.analyticsCardRenewals}</span>
        <strong>
          {row.due > 0
            ? formatMessage(copyPt.formatOf3, integer(row.renewed), integer(row.due))
            : copyPt.analyticsCardNoneDue}
        </strong>
        {row.due > 0 && <Meter tone="success" value={row.renewed / row.due} />}
      </li>
    </ul>
  );
}

export function RetentionView({
  row,
  semester,
}: {
  row: Retention | undefined;
  semester: Period;
}): ReactElement {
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
    <div className={styles.fill}>
      <dl className={styles.stats}>
        <Stat
          detail={formatMessage(copyPt.analyticsCardStudentsIn, semester.previous)}
          format={integer}
          label={copyPt.base}
          lead
          value={row.base}
        />
      </dl>
      {row.base > 0 && <Outcome row={row} stayed={stayed} />}
      <Arrivals row={row} semester={semester} />
    </div>
  );
}

/** The whole school's row for `semester`, from the server or the demonstration. */
function useRetentionRows(
  semester: Period,
  { demo, scenario }: { demo: boolean; scenario: Scenario },
): {
  rows: Retention[] | undefined;
  query: ReturnType<typeof trpc.dashboard.pedagogicalRetention.useQuery>;
} {
  const query = trpc.dashboard.pedagogicalRetention.useQuery(
    { group: "school", periodId: semester.id },
    { enabled: !demo && semester.previous !== null },
  );
  const rows = demo
    ? demoRetention({
        scenario,
        group: "school",
        teachers: [],
        age: "",
        cutoff: demoToday,
      })
    : query.data?.rows;
  return { rows, query };
}

function Body({
  semester,
  demo,
  scenario,
  chosen,
}: {
  semester: Period;
  demo: boolean;
  /** The demonstration scenario the module shows. */
  scenario: Scenario;
  /** The semester named in the export: null for the current one. */
  chosen: string | null;
}): ReactElement {
  const { rows, query } = useRetentionRows(semester, { demo, scenario });
  const row = rows?.find((candidate) => candidate.id === semester.id);
  const ready = semester.previous === null || rows !== undefined;
  return (
    <CardFrame
      actions={
        rows && !demo && semester.previous ? (
          <CatalogExportButton
            header
            request={retentionExport(chosen)}
            stale={query.isError || query.isPlaceholderData}
          />
        ) : null
      }
      busy={query.isFetching}
      card={card}
      period={semester.previous ? periodLabel(semester) : semester.period}
    >
      <CardResult failed={query.isError} retry={() => void query.refetch()}>
        {ready && <RetentionView row={row} semester={semester} />}
      </CardResult>
    </CardFrame>
  );
}

export function RetentionCard({ period }: AnalyticsCardProps): ReactElement {
  const semester = useCardSemester(period);
  if (semester.state === "ready")
    return (
      <Body
        chosen={period.semester ? semester.semester.period : null}
        demo={period.demo}
        scenario={period.scenario ?? "reference"}
        semester={semester.semester}
      />
    );
  return <SemesterPending card={card} state={semester} />;
}
