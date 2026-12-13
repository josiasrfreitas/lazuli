"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Badge, InlineSkeleton } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { StudentAvatar } from "~/components/student-avatar";
import { trpc } from "~/lib/trpc";
import { Metric, MetricGrid, Panel, RatioBar, ratioTone, type KitTone } from "./kit/kit";
import { AttendanceChart } from "./dashboard/attendance-chart";
import {
  attentionStudents,
  classNamesByStudent,
  formatRate,
  type TeacherMetrics,
} from "./dashboard/model";
import type { HomeState } from "./home-state";
import styles from "./home.module.css";

type WeeklyRows = RouterOutputs["teacherWorkspace"]["weeklyAttendance"];
type Refetch = () => Promise<object> | void;
type MetricsQuery = { data: TeacherMetrics | undefined; isError: boolean; refetch: Refetch };
type WeeklyQuery = { data: WeeklyRows | undefined; isError: boolean; refetch: Refetch };
const ATTENTION_PREVIEW = 6;

export const BADGE_FOR_TONE: Record<
  KitTone,
  "success" | "destructive" | "warning" | "neutral" | "info"
> = {
  present: "success",
  absent: "destructive",
  warning: "warning",
  neutral: "neutral",
  default: "info",
};

function weeklyTotals(rows: WeeklyRows | undefined): { present: number; marked: number } {
  const total = { present: 0, marked: 0 };
  for (const row of rows ?? []) {
    total.present += row.present;
    total.marked += row.marked;
  }
  return total;
}

function sumMissingGrades(home: HomeState["home"]): number | undefined {
  if (!home.data) return undefined;
  let sum = 0;
  for (const row of home.data.assessments) sum += row.missingGrades;
  return sum;
}

function attendanceDetail(totals: { present: number; marked: number }): string {
  return totals.marked > 0
    ? formatMessage(copyPt.formatOfAttended, totals.present, totals.marked)
    : copyPt.noConfirmedAttendanceRecords;
}

function pendingDetail(count: number | undefined): string | undefined {
  if (count === undefined) return undefined;
  return count > 0 ? copyPt.pendingAttendanceOrRecord : copyPt.allInGoodTime;
}

function gradesDetail(gradedStudents: number): string {
  if (gradedStudents === 0) return copyPt.noOpenAssessment;
  return formatMessage(
    copyPt.formatToAssess,
    gradedStudents,
    gradedStudents === 1 ? "aluno" : "alunos",
  );
}

function studentCountDetail(metrics: TeacherMetrics | undefined): string | undefined {
  return metrics && formatMessage(copyPt.formatOfCurrentStudents, metrics.studentCount);
}

function toneWhen(count: number | undefined, tone: KitTone): KitTone {
  return count ? tone : "default";
}

/** Four figures that answer "how are my students doing and what is waiting for me". */
export function HomeKpis({
  home,
  pending,
  metrics,
  weekly,
}: Pick<HomeState, "home" | "pending"> & {
  metrics: MetricsQuery;
  weekly: WeeklyQuery;
}): ReactElement {
  const totals = weeklyTotals(weekly.data);
  const rate = totals.marked > 0 ? totals.present / totals.marked : null;
  const attention = metrics.data ? attentionStudents(metrics.data.students).length : undefined;
  const missingGrades = sumMissingGrades(home);
  const pendingCount = pending.data?.length;
  const loading = <InlineSkeleton className="h-8 w-16 rounded-sm" />;
  return (
    <MetricGrid label={copyPt.summaryOfYourStudents}>
      <Metric
        label={copyPt.attendance30Days}
        value={weekly.data ? formatRate(rate) : loading}
        tone={ratioTone(rate)}
        detail={weekly.data && attendanceDetail(totals)}
      />
      <Metric
        label={copyPt.studentsInAttention}
        value={attention ?? loading}
        tone={toneWhen(attention, "warning")}
        detail={studentCountDetail(metrics.data)}
      />
      <Metric
        label={copyPt.lessonsWithoutRegistration}
        value={pendingCount ?? loading}
        tone={toneWhen(pendingCount, "absent")}
        detail={pendingDetail(pendingCount)}
      />
      <Metric
        label={copyPt.pendingGrades}
        value={missingGrades ?? loading}
        tone={toneWhen(missingGrades, "warning")}
        detail={home.data && gradesDetail(home.data.assessments.length)}
      />
    </MetricGrid>
  );
}

export function HomeAttention({ metrics }: { metrics: MetricsQuery }): ReactElement {
  const rows = metrics.data ? attentionStudents(metrics.data.students) : [];
  return (
    <Panel
      title={copyPt.studentsInAttention}
      labelledBy="teacher-attention-title"
      description={copyPt.healthAttendanceGradesAndIncidentsOfTheSemester}
      action={
        rows.length > ATTENTION_PREVIEW && (
          <Link href="/professor/alunos?atencao=1" className={styles.panelLink}>
            {copyPt.viewAll2}
            <ArrowUpRight aria-hidden="true" className="size-4" />
          </Link>
        )
      }
    >
      <AttentionBody metrics={metrics} rows={rows} />
    </Panel>
  );
}

function AttentionBody({
  metrics,
  rows,
}: {
  metrics: MetricsQuery;
  rows: ReturnType<typeof attentionStudents>;
}): ReactElement {
  if (metrics.isError)
    return <Retry message={copyPt.couldNotLoadIndicators} retry={metrics.refetch} />;
  if (!metrics.data) return <ListSkeleton />;
  if (rows.length === 0)
    return <p className={styles.quiet}>{copyPt.noStudentWithAnySignOfAttentionNow}</p>;
  const classes = classNamesByStudent(metrics.data.classes);
  return (
    <ul className={styles.attention}>
      {rows.slice(0, ATTENTION_PREVIEW).map(({ student, reasons }) => (
        <li key={student.id}>
          <Link href={`/professor/alunos/${student.id}`} className={styles.attentionRow}>
            <StudentAvatar name={student.name} colorKey={student.id} />
            <span className="min-w-0 flex-1">
              <strong>{student.name}</strong>
              <span className={styles.attentionClass}>
                {(classes.get(student.id) ?? []).join(" · ")}
              </span>
              <span className={styles.reasons}>
                {reasons.map((reason) => (
                  <Badge key={reason.key} variant={BADGE_FOR_TONE[reason.tone]}>
                    {reason.label}
                  </Badge>
                ))}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function HomeAttendance({
  weekly,
  metrics,
}: {
  weekly: WeeklyQuery;
  metrics: MetricsQuery;
}): ReactElement {
  const classes = trpc.teacherWorkspace.classes.useQuery();
  const ranked = rankedClassTotals(classes.data, weekly.data);
  const grades = new Map(metrics.data?.classes.map((row) => [row.id, row.grades]));
  return (
    <Panel
      title={copyPt.classAttendance}
      labelledBy="teacher-attendance-title"
      description={copyPt.attendanceRecordsConfirmedInTheLast30Days}
      action={
        <Link href="/professor/analytics" className={styles.panelLink}>
          {copyPt.indicators}
          <ArrowUpRight aria-hidden="true" className="size-4" />
        </Link>
      }
    >
      {weekly.isError && <Retry message={copyPt.couldNotLoadAttendance} retry={weekly.refetch} />}
      {!weekly.isError && weekly.data === undefined && <ListSkeleton />}
      {!weekly.isError && weekly.data !== undefined && (
        <>
          <AttendanceChart rows={weekly.data} label={copyPt.weeklyAttendanceOfYourStudents} />
          {ranked.length > 0 && (
            <ul className={styles.classRates} aria-label={copyPt.attendancePerClass}>
              {ranked.map(([id, row]) => (
                <ClassRate key={id} id={id} row={row} grade={grades.get(id)} />
              ))}
            </ul>
          )}
        </>
      )}
    </Panel>
  );
}

type ClassTotal = { name: string; present: number; marked: number };
type ClassRows = RouterOutputs["teacherWorkspace"]["classes"];

function rankedClassTotals(
  classes: ClassRows | undefined,
  weekly: WeeklyRows | undefined,
): Array<[string, ClassTotal]> {
  const totals = new Map<string, ClassTotal>();
  for (const row of classes ?? [])
    if (row.current) totals.set(row.id, { name: row.name, present: 0, marked: 0 });
  for (const row of weekly ?? []) {
    const total = totals.get(row.classId) ?? { name: row.className, present: 0, marked: 0 };
    total.present += row.present;
    total.marked += row.marked;
    totals.set(row.classId, total);
  }
  return [...totals].toSorted(
    ([, left], [, right]) =>
      Number(right.marked > 0) - Number(left.marked > 0) ||
      left.name.localeCompare(right.name, "pt-BR"),
  );
}

function ClassRate({
  id,
  row,
  grade,
}: {
  id: string;
  row: ClassTotal;
  grade: number | null | undefined;
}): ReactElement {
  const rate = row.marked > 0 ? row.present / row.marked : null;
  return (
    <li>
      <Link href={`/professor/turmas/${id}`} className={styles.classRate}>
        <span className={styles.classRateHead}>
          <strong>{row.name}</strong>
          <span data-tone={ratioTone(rate)}>{formatRate(rate)}</span>
        </span>
        <RatioBar
          ratio={rate ?? 0}
          tone={ratioTone(rate)}
          label={formatMessage(copyPt.formatAttendanceFor2, row.name, formatRate(rate))}
        />
        <span className={styles.classRateDetail}>
          {attendanceDetail(row)}
          {grade !== undefined &&
            grade !== null &&
            formatMessage(copyPt.formatAverage, Math.round(grade))}
        </span>
      </Link>
    </li>
  );
}

export function Retry({ message, retry }: { message: string; retry: Refetch }): ReactElement {
  return (
    <p className={styles.quiet} role="alert">
      {message}{" "}
      <button type="button" className={styles.inlineAction} onClick={() => void retry()}>
        {copyPt.tryAgain2}
      </button>
    </p>
  );
}

function ListSkeleton(): ReactElement {
  return (
    <div className="grid gap-3" role="status" aria-busy="true" aria-label={copyPt.loading}>
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex items-center gap-3">
          <InlineSkeleton className="size-8 rounded-full" />
          <div className="grid flex-1 gap-2">
            <InlineSkeleton className="h-3.5 w-40 max-w-full rounded-sm" />
            <InlineSkeleton className="h-3 w-24 rounded-sm" />
          </div>
        </div>
      ))}
    </div>
  );
}
