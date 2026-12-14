import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { PERCENT_SCALE } from "./model";
import type { ReactElement } from "react";
import { formatDateOnlyBR } from "~/lib/format";
import { useState } from "react";
import { trpc } from "~/lib/trpc";
import { QueryNotice } from "../finance-analytics/query-notice";
import { AttendanceTrend } from "../finance-analytics/attendance-trend";
import { ChartLayout, ChartPanel, Choices, Picker } from "./controls";
import { demoIndicators } from "./demo";
import {
  metricLabels,
  units,
  numberLabel,
  type Metric,
  type Period,
  type Indicators,
} from "./model";
import styles from "./pedagogical.module.css";
import { useStaffAccess } from "~/lib/staff-access-context";
const components = {
  attendance: copyPt.compensatedAttendance,
  grades: copyPt.grades,
  occurrences: copyPt.incidents,
  interventions: copyPt.monitoring,
};
/** Indicators per teacher rank teachers; without teacher performance they go by age only. */
function useIndicatorGroup(): {
  byTeacher: boolean;
  group: "teacher" | "age";
  setGroup: (group: "teacher" | "age") => void;
} {
  const byTeacher = useStaffAccess().can("teacher-performance");
  const [chosen, setGroup] = useState<"teacher" | "age">("teacher");
  return { byTeacher, group: byTeacher ? chosen : "age", setGroup };
}

export function IndicatorsSection({
  period,
  demo,
  expanded,
}: {
  period: Period;
  demo: boolean;
  expanded: boolean;
}): ReactElement {
  const { byTeacher, group, setGroup } = useIndicatorGroup();
  const [metric, setMetric] = useState<Metric>("score");
  const [selected, setSelected] = useState("");
  const query = trpc.dashboard.pedagogicalIndicators.useQuery(
    { periodId: period.id, group },
    { enabled: !demo },
  );
  const data = demo ? demoIndicators(group, period) : query.data;
  const active = activeGroup(data, selected);
  return (
    <>
      <div className={styles.controls}>
        <Choices
          choices={metricLabels}
          value={metric}
          label={copyPt.indicator}
          change={setMetric}
        />
        {byTeacher && (
          <Choices
            choices={{ teacher: copyPt.teacher2, age: copyPt.ageRange }}
            value={group}
            label={copyPt.groupIndicators}
            change={setGroup}
          />
        )}
      </div>
      {data && active && (
        <ChartLayout>
          <Comparison
            data={data}
            metric={metric}
            group={group}
            active={active}
            setSelected={setSelected}
          />
          <IndicatorPanel data={data} metric={metric} active={active} setSelected={setSelected} />
          <IndicatorDetail
            metric={metric}
            active={active}
            expanded={expanded}
            weekly={data.weekly}
          />
        </ChartLayout>
      )}
      {data && !active && <p>{copyPt.noStudentsEnrolledInThisPeriod}</p>}
      {!data && <QueryNotice failed={query.isError} retry={() => void query.refetch()} />}
    </>
  );
}
type Active = Indicators["groups"][number];

/** The selected group, or the first one when nothing valid is selected. */
function activeGroup(data: Indicators | undefined, selected: string): Active | undefined {
  return data?.groups.find((entry) => entry.id === selected) ?? data?.groups[0];
}
type PanelProps = {
  data: Indicators;
  active: Active;
  metric: Metric;
  setSelected: (id: string) => void;
};
const metricNotes = {
  score: copyPt.averageScoresStudentsEvidenceScale0100,
  attendance: copyPt.attendanceRecordsOnDiallingOnConfirmedAttendanceRecords,
  grades: copyPt.averageGradesPerStudentScaleFrom0To100,
  occurrences: copyPt.eventsRecordedAmongStudentsAttendanceOrIncidentPeriod,
};
function Comparison({
  data,
  active,
  group,
  metric,
  setSelected,
}: PanelProps & { group: "age" | "teacher" }): ReactElement {
  const max =
    metric === "occurrences"
      ? Math.max(1, ...data.groups.map((entry) => entry.occurrences.value ?? 0))
      : PERCENT_SCALE;
  return (
    <ChartPanel
      title={
        group === "teacher" && metric === "score"
          ? copyPt.scoreByTeacher
          : formatMessage(
              copyPt.formatPer,
              metricLabels[metric],
              group === "teacher" ? "professor" : copyPt.ageRange2,
            )
      }
      note={metricNotes[metric]}
    >
      <div className={styles.bars}>
        {data.groups.map((entry) => (
          <button
            aria-pressed={entry.id === active.id}
            key={entry.id}
            onClick={() => setSelected(entry.id)}
          >
            <span>{entry.label}</span>
            <strong>
              {numberLabel(entry[metric].value)} {entry[metric].value !== null && units[metric]}
            </strong>
            <svg viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true">
              <rect width="100" height="4" fill="var(--analytics-indicator-surface)" />
              <rect
                width={((entry[metric].value ?? 0) / max) * PERCENT_SCALE}
                height="4"
                fill="var(--analytics-indicator)"
              />
            </svg>
            <small>
              {entry[metric].covered} {copyPt.of} {entry.base} {copyPt.studentsWithData}
            </small>
          </button>
        ))}
      </div>
    </ChartPanel>
  );
}
const detailTitles = {
  score: copyPt.scoreComposition,
  attendance: copyPt.weeklyAttendance,
  grades: copyPt.gradeCoverage,
  occurrences: copyPt.coverageOfIncidents,
};
function IndicatorPanel({ data, active, metric, setSelected }: PanelProps): ReactElement {
  return (
    <ChartPanel title={detailTitles[metric]}>
      <Picker
        label={copyPt.groupInDetail}
        value={active.id}
        change={setSelected}
        options={data.groups}
      />
      {metric === "attendance" && (
        <AttendanceTrend
          group={active.id}
          rows={data.weekly.map((row) => ({
            ...row,
            classId: row.groupId,
            className: active.label,
          }))}
        />
      )}
      {metric === "score" && (
        <div className={styles.breakdown}>
          {active.components.map((component) => (
            <div key={component.key}>
              <span>
                {components[component.key]}{" "}
                <small>
                  {copyPt.bulletWeight} {component.weight}%
                </small>
              </span>
              <strong>{numberLabel(component.value)}</strong>
            </div>
          ))}
        </div>
      )}
      {(metric === "grades" || metric === "occurrences") && (
        <div className={styles.coverage}>
          <strong>
            {active[metric].covered} / {active.base}
          </strong>
          <p>
            {copyPt.studentsWith}{" "}
            {metric === "grades"
              ? copyPt.gradesRegistered
              : copyPt.confirmedAttendanceOrRecordedIncident}
          </p>
        </div>
      )}
      {metric === "score" && (
        <p>{copyPt.theScoreEachStudentRedistributesWeightCoverageEachComponent}</p>
      )}
    </ChartPanel>
  );
}
function IndicatorDetail({
  active,
  expanded,
  metric,
  weekly,
}: {
  active: Active;
  expanded: boolean;
  metric: Metric;
  weekly: Indicators["weekly"];
}): ReactElement {
  return (
    <details className={styles.detail} key={String(expanded)} open={expanded}>
      <summary>
        {copyPt.checkTheValuesOf} {active.label}
      </summary>
      <div className={styles.breakdown}>
        {(Object.keys(metricLabels) as Metric[]).map((measure) => (
          <div key={measure}>
            <span>{metricLabels[measure]}</span>
            <strong>
              {numberLabel(active[measure].value)}{" "}
              {active[measure].value !== null && units[measure]}
            </strong>
            <span>
              {active[measure].covered} {copyPt.of} {active.base} {copyPt.students2}
            </span>
          </div>
        ))}
      </div>
      {metric === "attendance" && (
        <div className={styles.tableWrap}>
          <table>
            <caption>{copyPt.attendanceRecordsConfirmedPerWeek}</caption>
            <thead>
              <tr>
                <th>{copyPt.week2}</th>
                <th>{copyPt.attendanceRecords2}</th>
                <th>{copyPt.bookings}</th>
              </tr>
            </thead>
            <tbody>
              {weekly
                .filter((row) => row.groupId === active.id)
                .map((row) => (
                  <tr key={row.week}>
                    <th>{formatDateOnlyBR(row.week)}</th>
                    <td>{row.present}</td>
                    <td>{row.marked}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
      <p>{copyPt.groupsUseHolderEndPeriodOrAppearAsGaps}</p>
    </details>
  );
}
