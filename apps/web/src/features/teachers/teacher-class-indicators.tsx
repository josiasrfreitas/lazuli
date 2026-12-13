import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import Link from "next/link";
import { ArrowUpRight, BookOpen, CalendarCheck } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import { Button, InlineSkeleton } from "@lazuli/ui";
import { pptTeacherLabel } from "~/lib/format";
import { formatClassSchedule } from "~/features/classes/labels";
import { metricNumber } from "./format";
import styles from "./teacher-class-indicators.module.css";

type Metrics = RouterOutputs["teachers"]["metrics"];
type MetricClass = Metrics["classes"][number];
const PREVIEW_CLASS_COUNT = 6;
type Props = {
  teacherName: string | null;
  kind: "learning" | "attendance";
  data: Metrics | undefined;
  pending: boolean;
  onDetails: (button: HTMLButtonElement) => void;
};
export function TeacherClassIndicators({
  kind,
  data,
  pending,
  onDetails,
  teacherName,
}: Props): ReactElement {
  const learning = kind === "learning";
  const title = learning ? copyPt.learning : copyPt.attendance;
  const rows = data?.classes.slice(0, PREVIEW_CLASS_COUNT) ?? [];
  const value = learning ? data?.grades : data?.attendance.percent;
  return (
    <section className={styles.card} aria-label={title} aria-busy={pending}>
      <IndicatorHeader learning={learning} pending={pending} value={value} />
      <div className={styles.columns}>
        <span>{copyPt.stageAndTime}</span>
        {!learning && <span>{copyPt.attendanceRecords}</span>}
        <span>{learning ? copyPt.average100 : copyPt.absences}</span>
      </div>
      <IndicatorRows
        pptLabel={pptTeacherLabel(teacherName)}
        rows={rows}
        pending={pending}
        learning={learning}
      />
      {!pending && <IndicatorEmpty data={data} />}
      <IndicatorFooter data={data} learning={learning} onDetails={onDetails} />
    </section>
  );
}
function IndicatorRows({
  pptLabel,
  rows,
  pending,
  learning,
}: {
  pptLabel: string;
  rows: MetricClass[];
  pending: boolean;
  learning: boolean;
}): ReactElement {
  if (pending)
    return (
      <ul className={styles.rows}>
        {Array.from({ length: PREVIEW_CLASS_COUNT }, (_empty, index) => (
          <li key={index} className={styles.loading}>
            <InlineSkeleton className="w-3/5" />
            <InlineSkeleton className="w-8" />
          </li>
        ))}
      </ul>
    );
  return (
    <ul className={styles.rows}>
      {rows.map((row) => (
        <IndicatorRow
          stage={stageLabel(row, pptLabel)}
          key={row.id}
          row={row}
          learning={learning}
        />
      ))}
    </ul>
  );
}
function stageLabel(row: MetricClass, pptLabel: string): string {
  if (row.stages.length > 0) return row.stages.join(", ");
  return row.scheduleType === "PERSONALIZED" ? pptLabel : copyPt.stageNotDefined;
}
function indicatorValue(row: MetricClass, learning: boolean): string {
  if (learning) return row.grades === null ? copyPt.noGrades : metricNumber(row.grades);
  return row.attendance.percent === null
    ? copyPt.attendanceNotTaken
    : `${metricNumber(row.attendance.percent)}%`;
}
function IndicatorRow({
  row,
  learning,
  stage,
}: {
  row: MetricClass;
  learning: boolean;
  stage: string;
}): ReactElement {
  const schedule = formatClassSchedule(row.schedule) || copyPt.timetableNotSet;
  return (
    <li>
      <Link
        className={styles.row}
        href={`/turmas/${row.id}`}
        aria-label={formatMessage(copyPt.formatOpenClass, row.name)}
      >
        <div className={styles.identity}>
          <b title={stage}>{stage}</b>
          <small title={schedule}>{schedule}</small>
        </div>
        {!learning && (
          <span className={styles.calls} title={copyPt.confirmedAttendanceRecordsLessonsHeld}>
            {row.calls.confirmed}/{row.calls.due}
          </span>
        )}
        <strong
          className={styles.value}
          data-empty={(learning ? row.grades : row.attendance.percent) === null || undefined}
        >
          {indicatorValue(row, learning)}
        </strong>
      </Link>
    </li>
  );
}
function IndicatorEmpty({ data }: { data: Metrics | undefined }): ReactElement | null {
  if (!data) return <p className={styles.empty}>{copyPt.indicatorsUnavailable}</p>;
  if (data.classes.length === 0)
    return <p className={styles.empty}>{copyPt.noCurrentClassToFollow}</p>;
  return null;
}
function IndicatorFooter({
  data,
  learning,
  onDetails,
}: Pick<Props, "data" | "onDetails"> & { learning: boolean }): ReactElement {
  let evidence = copyPt.absencesWithoutAbatementByRepositions;
  if (learning)
    evidence = data
      ? formatMessage(copyPt.formatOfStudentsAssessed, data.assessedStudents, data.studentCount)
      : copyPt.gradesInThePeriodOfOperation;
  const action =
    data && data.classes.length > PREVIEW_CLASS_COUNT
      ? formatMessage(copyPt.formatViewClasses, data.classes.length)
      : copyPt.viewDetails;
  return (
    <footer className={styles.footer}>
      <span>{evidence}</span>
      <Button
        variant="link"
        size="inline"
        disabled={!data}
        onClick={(event) => onDetails(event.currentTarget)}
      >
        {action}
        <ArrowUpRight aria-hidden="true" />
      </Button>
    </footer>
  );
}

function IndicatorHeader({
  learning,
  pending,
  value,
}: {
  learning: boolean;
  pending: boolean;
  value: number | null | undefined;
}): ReactElement {
  const title = learning ? copyPt.learning : copyPt.attendance;
  const Icon = learning ? BookOpen : CalendarCheck;
  return (
    <header className={styles.header}>
      <h2>
        <Icon aria-hidden="true" />
        {title}
      </h2>
      <div className={styles.summary}>
        {pending ? (
          <InlineSkeleton className="w-12" />
        ) : (
          <strong>
            {metricNumber(value)}
            {!learning && value !== null && value !== undefined && <small>%</small>}
          </strong>
        )}
        <span>{learning ? copyPt.generalAverage : copyPt.absences3}</span>
      </div>
    </header>
  );
}
