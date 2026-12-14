"use client";

import copyPt from "../../../i18n/pt";
import { formatMessage } from "../../../i18n/format-message";
import { cn } from "@lazuli/ui/lib/utils";
import { Gauge } from "lucide-react";
import type { ReactElement } from "react";

import { trpc } from "~/lib/trpc";
import { CatalogExportButton } from "~/components/catalog-export-button";

import motion from "../../catalog-blocks/motion.module.css";
import { demoIndicators } from "../../pedagogical-analytics/demo";
import { numberLabel, type Indicators, type Period } from "../../pedagogical-analytics/model";
import { inAgeOrder } from "../age-order";
import { cardMeta } from "../card-catalog";
import { compositionExport } from "../exports";
import { CardEmpty, CardFrame, CardResult, integer } from "../card-frame";
import type { AnalyticsCardProps } from "../card-props";
import styles from "../cards.module.css";
import { Meter } from "../meter";
import { useCardSemester } from "./semester";
import { SemesterPending } from "./semester-pending";

/*
 * The score's components for every age band at once, with their weights (the Indicadores subject
 * shows one group's composition at a time). Same read as the subject, grouped by age.
 */

const card = cardMeta("pedagogico.composicao")!;
type Group = Indicators["groups"][number];
type Component = Group["components"][number];
const PERCENT = 100;

const COMPONENT_LABEL: Record<Component["key"], string> = {
  attendance: copyPt.compensatedAttendance,
  grades: copyPt.grades,
  occurrences: copyPt.incidents,
  interventions: copyPt.monitoring,
};

export function CompositionView({
  groups: received,
  semester,
}: {
  groups: readonly Group[];
  semester: string;
}): ReactElement {
  const groups = inAgeOrder(received);
  const columns = groups[0]?.components ?? [];
  const anyValue = groups.some((group) => group.components.some((part) => part.value !== null));
  if (!anyValue)
    return (
      <CardEmpty
        description={copyPt.analyticsCardScoreEmptyDescription}
        icon={<Gauge aria-hidden="true" />}
        title={formatMessage(copyPt.analyticsCardScoreEmptyTitle, semester)}
      />
    );
  return (
    <div className={styles.tableWrap}>
      <table className={cn(styles.table, motion.rows)}>
        <thead>
          <tr>
            <th scope="col">{copyPt.ageRange}</th>
            {columns.map((part) => (
              <th key={part.key} scope="col">
                {COMPONENT_LABEL[part.key]}
                <small>{formatMessage(copyPt.analyticsCardWeight, part.weight)}</small>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((group) => (
            <tr key={group.id}>
              <th scope="row">
                {group.label}
                <small>{formatMessage(copyPt.formatStudents, integer(group.base))}</small>
              </th>
              {group.components.map((part) => (
                <td key={part.key}>
                  {part.value === null ? (
                    <span className={styles.missing}>{copyPt.noRecords}</span>
                  ) : (
                    <>
                      <strong>{numberLabel(part.value)}</strong>
                      <Meter value={part.value / PERCENT} />
                    </>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Body({
  semester,
  demo,
  chosen,
}: {
  semester: Period;
  demo: boolean;
  /** The semester named in the export: null for the current one. */
  chosen: string | null;
}): ReactElement {
  const query = trpc.dashboard.pedagogicalIndicators.useQuery(
    { periodId: semester.id, group: "age" },
    { enabled: !demo },
  );
  const data = demo ? demoIndicators("age", semester) : query.data;
  return (
    <CardFrame
      actions={
        data && !demo ? (
          <CatalogExportButton
            header
            request={compositionExport(chosen)}
            stale={query.isError || query.isPlaceholderData}
          />
        ) : null
      }
      busy={query.isFetching}
      card={card}
      period={semester.period}
    >
      <CardResult failed={query.isError} retry={() => void query.refetch()}>
        {data && <CompositionView groups={data.groups} semester={semester.period} />}
      </CardResult>
    </CardFrame>
  );
}

export function CompositionCard({ period }: AnalyticsCardProps): ReactElement {
  const semester = useCardSemester(period);
  if (semester.state === "ready")
    return (
      <Body
        chosen={period.semester ? semester.semester.period : null}
        demo={period.demo}
        semester={semester.semester}
      />
    );
  return <SemesterPending card={card} state={semester} />;
}
