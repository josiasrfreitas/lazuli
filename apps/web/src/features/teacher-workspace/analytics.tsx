"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement } from "react";
import { InlineSkeleton, SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { trpc, type QueryResult } from "~/lib/trpc";
import { Metric, MetricGrid, Panel, ratioTone } from "./kit/kit";
import { TeacherPage } from "./shared";
import { Retry } from "./home-insights";
import { AttendanceChart } from "./dashboard/attendance-chart";
import { BookGrades, ClassComparison } from "./dashboard/indicator-groups";
import { IndicatorStudents, type IndicatorStudent } from "./dashboard/indicator-students";
import {
  attentionStudents,
  classNamesByStudent,
  formatGrade,
  formatRate,
  gradeTone,
  useTeacherMetrics,
  type TeacherMetrics,
} from "./dashboard/model";
import styles from "./dashboard/indicators.module.css";

const PERIODS = {
  "30": copyPt.value30Days,
  "90": copyPt.value90Days,
  "180": copyPt.value180Days,
} as const;
type Period = keyof typeof PERIODS;
const DAYS = { "30": 30, "90": 90, "180": 180 } as const satisfies Record<Period, number>;
type PeriodRows = RouterOutputs["teacherWorkspace"]["analytics"];

/** Indicators of the teacher's own students: the period filters attendance; the rest is the semester. */
export function TeacherAnalytics(): ReactElement {
  const [period, setPeriod] = useState<Period>("30");
  const [classId, setClassId] = useState("");
  const days = DAYS[period];
  const metrics = useTeacherMetrics();
  const recent = trpc.teacherWorkspace.analytics.useQuery({ days });
  const weekly = trpc.teacherWorkspace.weeklyAttendance.useQuery({ days });
  const classes = metrics.data?.classes ?? [];
  const selected = classes.find((row) => row.id === classId);
  return (
    <TeacherPage title={copyPt.indicators} description={analyticsDescription(metrics.data)}>
      <div className={styles.filters}>
        <div className={styles.filter}>
          <span className={styles.toolLabel} id="indicator-period">
            {copyPt.attendanceOfTheLast}
          </span>
          <SegmentedControl
            size="sm"
            aria-labelledby="indicator-period"
            value={period}
            onValueChange={(value) => {
              if (value && Object.hasOwn(PERIODS, value)) setPeriod(value as Period);
            }}
          >
            {Object.entries(PERIODS).map(([key, label]) => (
              <SegmentedControlItem key={key} value={key}>
                {label}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </div>
        {classes.length > 1 && (
          <div className={styles.chips} role="group" aria-label={copyPt.class}>
            {[{ id: "", name: "Todas as turmas" }, ...classes].map((row) => (
              <button
                key={row.id || "all"}
                type="button"
                className={styles.chip}
                aria-pressed={classId === row.id}
                onClick={() => setClassId(row.id)}
              >
                {row.name}
              </button>
            ))}
          </div>
        )}
      </div>
      <AnalyticsBody
        metrics={metrics}
        classId={classId}
        className={selected?.name}
        days={days}
        recent={recent.data}
        weekly={weekly}
      />
    </TeacherPage>
  );
}

function analyticsDescription(metrics: TeacherMetrics | undefined): string {
  if (!metrics) return copyPt.yourStudentsAndClassesInTheCurrentSemester;
  return formatMessage(
    copyPt.formatYourStudentsAndClasses,
    metrics.semesters.join(" · ") || copyPt.currentSemester2,
  );
}

function AnalyticsBody({
  metrics,
  ...props
}: Omit<Parameters<typeof Indicators>[0], "metrics"> & {
  metrics: ReturnType<typeof useTeacherMetrics>;
}): ReactElement {
  if (metrics.isError)
    return (
      <Panel>
        <Retry message={copyPt.couldNotLoadIndicators} retry={metrics.refetch} />
      </Panel>
    );
  if (!metrics.data) return <IndicatorsSkeleton />;
  return <Indicators metrics={metrics.data} {...props} />;
}

type WeeklyQuery = QueryResult<RouterOutputs["teacherWorkspace"]["weeklyAttendance"]>;
type PeriodTotals = { present: number; absent: number };
const CALLS_GOOD = 0.95;
const CALLS_LOW = 0.8;

function periodTotals(rows: PeriodRows): PeriodTotals {
  const total = { present: 0, absent: 0 };
  for (const row of rows) {
    total.present += row.present;
    total.absent += row.absent;
  }
  return total;
}

function periodDetail(recent: PeriodRows | undefined, totals: PeriodTotals): string | undefined {
  if (!recent) return undefined;
  return totals.present + totals.absent > 0
    ? formatMessage(copyPt.formatPresentAbsent, totals.present, totals.absent)
    : copyPt.noConfirmedAttendanceRecords;
}

function callsRatio(calls: { due: number; confirmed: number }): number | null {
  return calls.due > 0 ? calls.confirmed / calls.due : null;
}

function Indicators({
  metrics,
  classId,
  className,
  days,
  recent,
  weekly,
}: {
  metrics: TeacherMetrics;
  classId: string;
  className: string | undefined;
  days: number;
  recent: PeriodRows | undefined;
  weekly: WeeklyQuery;
}): ReactElement {
  const group = metrics.classes.find((row) => row.id === classId);
  const ids = group ? new Set(group.studentIds) : undefined;
  const students = metrics.students.filter((row) => !ids || ids.has(row.id));
  const names = classNamesByStudent(metrics.classes);
  const periodRows = (recent ?? []).filter((row) => !classId || row.classId === classId);
  const rows: IndicatorStudent[] = students.map((student) => ({
    ...student,
    classes: names.get(student.id) ?? [],
    period: periodTotals(periodRows.filter((row) => row.studentId === student.id)),
  }));
  return (
    <>
      <IndicatorMetrics
        label={
          className
            ? formatMessage(copyPt.formatIndicatorsFor, className)
            : copyPt.indicatorsOfYourClasses
        }
        days={days}
        recent={recent}
        totals={periodTotals(periodRows)}
        calls={group?.calls ?? metrics.calls}
        grades={group ? group.grades : metrics.grades}
        students={students}
        occurrences={metrics.occurrences.filter((row) => !ids || ids.has(row.studentId))}
      />
      <div className={styles.split}>
        <Panel
          title={copyPt.weeklyAttendance}
          description={formatMessage(copyPt.formatAttendanceConfirmedInTheLastDays, days)}
        >
          <WeeklyChart weekly={weekly} classId={classId} />
        </Panel>
        <Panel
          title={copyPt.gradesPerBook}
          description={copyPt.averagesOfTheSemesterPerBlockOfAssessment}
        >
          <BookGrades books={metrics.books} />
        </Panel>
      </div>
      {!classId && (
        <Panel
          title={copyPt.myClasses}
          description={copyPt.currentSemesterWithAttendanceRecordsYouConfirmed}
        >
          <ClassComparison classes={metrics.classes} students={metrics.students} />
        </Panel>
      )}
      <Panel
        title={copyPt.students}
        description={copyPt.healthStatusAttendanceGradesAndIncidentsThatYouFollow}
      >
        <IndicatorStudents rows={rows} days={days} />
      </Panel>
    </>
  );
}

function IndicatorMetrics({
  label,
  days,
  recent,
  totals,
  calls,
  grades,
  students,
  occurrences,
}: {
  label: string;
  days: number;
  recent: PeriodRows | undefined;
  totals: PeriodTotals;
  calls: TeacherMetrics["calls"];
  grades: TeacherMetrics["grades"];
  students: TeacherMetrics["students"];
  occurrences: TeacherMetrics["occurrences"];
}): ReactElement {
  const marked = totals.present + totals.absent;
  const rate = marked > 0 ? totals.present / marked : null;
  const callRate = callsRatio(calls);
  const attention = attentionStudents(students).length;
  const open = occurrences.filter((row) => row.status !== "CLOSED").length;
  return (
    <MetricGrid label={label}>
      <Metric
        label={formatMessage(copyPt.formatAttendanceDays, days)}
        value={recent ? formatRate(rate) : <InlineSkeleton className="h-8 w-16 rounded-sm" />}
        tone={ratioTone(rate)}
        detail={periodDetail(recent, totals)}
      />
      <Metric
        label={copyPt.averageGrade}
        value={formatGrade(grades)}
        tone={gradeTone(grades)}
        detail={copyPt.scale0100Cut60}
      />
      <Metric
        label={copyPt.confirmedAttendanceRecords}
        value={callRate === null ? "—" : formatRate(callRate)}
        tone={
          callRate === null ? "neutral" : ratioTone(callRate, { good: CALLS_GOOD, low: CALLS_LOW })
        }
        detail={formatMessage(copyPt.formatOfLessons, calls.confirmed, calls.due)}
      />
      <Metric
        label={copyPt.studentsInAttention}
        value={attention}
        tone={attention > 0 ? "warning" : "default"}
        detail={formatMessage(copyPt.formatOfStudents, students.length)}
      />
      <Metric
        label={copyPt.incidents}
        value={occurrences.length}
        detail={open > 0 ? formatMessage(copyPt.formatOutstanding, open) : copyPt.noneOpen}
      />
    </MetricGrid>
  );
}

function WeeklyChart({ weekly, classId }: { weekly: WeeklyQuery; classId: string }): ReactElement {
  if (weekly.isError)
    return <Retry message={copyPt.couldNotLoadAttendance} retry={weekly.refetch} />;
  if (!weekly.data) return <InlineSkeleton className="h-48 w-full rounded-lg" />;
  return <AttendanceChart rows={weekly.data} classId={classId} />;
}

const METRIC_SKELETON_COUNT = 4;
const SKELETON_METRICS = Array.from({ length: METRIC_SKELETON_COUNT }, (_slot, index) => index);

function IndicatorsSkeleton(): ReactElement {
  return (
    <div
      className="grid gap-4"
      role="status"
      aria-busy="true"
      aria-label={copyPt.loadingIndicators}
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {SKELETON_METRICS.map((row) => (
          <InlineSkeleton key={row} className="h-24 rounded-xl" />
        ))}
      </div>
      <InlineSkeleton className="h-64 rounded-xl" />
      <InlineSkeleton className="h-80 rounded-xl" />
    </div>
  );
}
