"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { formatClassScheduleType } from "@lazuli/domain";
import { useState, type ReactElement } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  BookOpen,
  CalendarCheck,
  ChevronDown,
  HeartPulse,
  History,
  Users,
} from "lucide-react";
import { Badge, Button, EmptyState } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { trpc } from "~/lib/trpc";
import { metricNumber } from "./format";
import { TeacherClasses } from "./teacher-classes";
import { TeacherClassMetricsLoading } from "./teacher-class-metrics-loading";
import {
  orderTeacherClasses,
  filterTeacherClasses,
  type TeacherClassFilters,
  type TeacherClassOrder,
  type TeacherClassDirection,
  type TeacherMetricClass,
} from "./teacher-class-order";
import { HealthScoreValue } from "./health-score-value";
import styles from "./teacher-class-metrics.module.css";

type Metrics = RouterOutputs["teachers"]["metrics"];
type CurrentClass = RouterOutputs["teachers"]["byId"]["currentClasses"][number];
type Student = RouterOutputs["teachers"]["metrics"]["students"][number];

export function TeacherClassMetrics({
  id,
  back,
  order,
  direction,
  filters,
  onClearFilters,
}: {
  id: string;
  back: string;
  order: TeacherClassOrder;
  direction: TeacherClassDirection;
  filters: TeacherClassFilters;
  onClearFilters: () => void;
}): ReactElement {
  const query = trpc.teachers.metrics.useQuery(
    { id },
    { staleTime: 60_000, refetchOnWindowFocus: false },
  );
  const data = query.data;
  const profile = trpc.teachers.byId.useQuery({ id }, { enabled: !data });
  const rows = directoryRows(data, {
    filters,
    order,
    direction,
    currentClasses: profile.data?.currentClasses,
  });
  const showRows = Boolean(data || rows.length > 0);
  return (
    <section className={styles.directory} aria-label={copyPt.indicatorsOfCurrentClass}>
      <ClassDirectoryHeading data={data} filters={filters} count={rows.length} />
      {query.isError && (
        <div role="alert" className={styles.error}>
          <p>{copyPt.unableToUpdateClassIndicators}</p>
          <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
            {copyPt.tryAgain2}
          </Button>
        </div>
      )}
      {!showRows && !query.isError && <TeacherClassMetricsLoading />}
      {showRows && (
        <ClassDirectoryRows
          data={data}
          rows={rows}
          order={order}
          back={back}
          onClearFilters={onClearFilters}
        />
      )}
      {data && rows.length > 0 && (
        <p className={styles.note}>{copyPt.theScoreAverageStudentsDataUnavailableAreEndOrdering}</p>
      )}
      <ClassLinksHistory id={id} back={back} />
    </section>
  );
}

function ClassLinksHistory({ id, back }: { id: string; back: string }): ReactElement {
  const [allLinks, setAllLinks] = useState(false);
  return (
    <>
      <div className={styles.history}>
        <Button
          size="sm"
          variant="ghost"
          aria-expanded={allLinks}
          aria-controls={`teacher-links-${id}`}
          onClick={() => setAllLinks((value) => !value)}
        >
          <History aria-hidden="true" />
          {copyPt.allLinks}
          <ChevronDown aria-hidden="true" className={allLinks ? "rotate-180" : "rotate-0"} />
        </Button>
        <span>{copyPt.includesPreviousAndScheduledClasses}</span>
      </div>
      {allLinks && (
        <div id={`teacher-links-${id}`}>
          <TeacherClasses teacherId={id} back={back} />
        </div>
      )}
    </>
  );
}

function ClassMetricCard({
  row,
  students,
  order,
  back,
}: {
  row: CurrentClass | TeacherMetricClass;
  students: Student[];
  order: TeacherClassOrder;
  back: string;
}): ReactElement {
  return (
    <li>
      <Link
        className={styles.card}
        href={`/turmas/${row.id}?voltar=${encodeURIComponent(back)}`}
        aria-label={formatMessage(copyPt.formatOpenClass, row.name)}
      >
        <header className={styles.identity}>
          <div>
            <BookOpen aria-hidden="true" />
            <h3>{row.name}</h3>
          </div>
          <ArrowUpRight aria-hidden="true" className={styles.openIcon} />
        </header>
        {"studentIds" in row ? (
          <ClassMetricValues row={row} order={order} students={students} />
        ) : (
          <Badge variant="neutral">{formatClassScheduleType(row.scheduleType)}</Badge>
        )}
      </Link>
    </li>
  );
}

function ClassMetricValues({
  row,
  order,
  students,
}: {
  row: TeacherMetricClass;
  order: TeacherClassOrder;
  students: Student[];
}): ReactElement {
  const covered = students.filter((student) => student.score !== null).length;
  const attention = students.filter((student) => student.level === "ATTENTION").length;
  const priority = students.filter((student) => student.level === "PRIORITY").length;
  return (
    <>
      <ClassCohort row={row} attention={attention} priority={priority} />
      <ClassReadings row={row} order={order} covered={covered} />
      <footer className={styles.calls}>
        <span>{copyPt.confirmedAttendanceRecords}</span>
        <strong>
          {row.calls.due ? (
            <>
              {row.calls.confirmed}
              <span> / {row.calls.due}</span>
            </>
          ) : (
            <span>{copyPt.noLessonsHeld}</span>
          )}
        </strong>
      </footer>
    </>
  );
}

function ClassDirectoryRows({
  data,
  rows,
  order,
  back,
  onClearFilters,
}: {
  data: Metrics | undefined;
  rows: (CurrentClass | TeacherMetricClass)[];
  order: TeacherClassOrder;
  back: string;
  onClearFilters: () => void;
}): ReactElement {
  if (rows.length > 0)
    return (
      <ul className={styles.grid}>
        {rows.map((row) => (
          <ClassMetricCard
            key={row.id}
            row={row}
            students={
              "studentIds" in row && data
                ? data.students.filter((student) => row.studentIds.includes(student.id))
                : []
            }
            order={order}
            back={back}
          />
        ))}
      </ul>
    );
  if (data && data.classes.length > 0)
    return (
      <EmptyState
        title={copyPt.noClassWithTheseFilters}
        description={copyPt.tryAnotherTypeClassOrRemoveAttentionFilter}
        action={
          <Button variant="secondary" size="sm" onClick={onClearFilters}>
            {copyPt.clearFilters}
          </Button>
        }
      />
    );
  return (
    <EmptyState
      title={copyPt.noCurrentClass2}
      description={copyPt.statisticsAppearWhenThereClassUnderRemainAvailableBelow}
    />
  );
}

function ClassCohort({
  row,
  attention,
  priority,
}: {
  row: TeacherMetricClass;
  attention: number;
  priority: number;
}): ReactElement {
  return (
    <div className={styles.cohort}>
      <span>
        <Users aria-hidden="true" />
        {row.studentCount} {row.studentCount === 1 ? "aluno" : "alunos"}
      </span>
      <Badge variant="neutral">{formatClassScheduleType(row.scheduleType)}</Badge>
      {attention > 0 && (
        <Badge variant="warning">
          {attention} {attention === 1 ? copyPt.studentInAttention : copyPt.studentsInAttention2}
        </Badge>
      )}
      {priority > 0 && (
        <Badge variant="destructive">
          {priority} {priority === 1 ? copyPt.priorityStudent : copyPt.priorityStudents}
        </Badge>
      )}
    </div>
  );
}

function ClassReadings({
  row,
  order,
  covered,
}: {
  row: TeacherMetricClass;
  order: TeacherClassOrder;
  covered: number;
}): ReactElement {
  return (
    <dl className={styles.metrics}>
      <div data-emphasis={order === "score" || undefined}>
        <dt>
          <HeartPulse aria-hidden="true" />
          {copyPt.averageScore}
        </dt>
        <dd data-empty={row.score === null || undefined}>
          {row.score === null ? copyPt.noScore : <HealthScoreValue value={row.score} />}
        </dd>
        <dd className={styles.evidence}>
          {covered} {copyPt.of} {row.studentCount} {copyPt.withData}
        </dd>
      </div>
      <div data-emphasis={order === "grades" || undefined}>
        <dt>
          <BookOpen aria-hidden="true" />
          {copyPt.averageGrade}
        </dt>
        <dd data-empty={row.grades === null || undefined}>
          {row.grades === null ? copyPt.noGrades : metricNumber(row.grades)}
        </dd>
        <dd className={styles.evidence}>{copyPt.scaleFrom0To100}</dd>
      </div>
      <div data-emphasis={order === "absence" || undefined}>
        <dt>
          <CalendarCheck aria-hidden="true" />
          {copyPt.absences}
        </dt>
        <dd data-empty={row.attendance.percent === null || undefined}>
          {row.attendance.percent === null
            ? copyPt.attendanceNotTaken
            : `${metricNumber(row.attendance.percent)}%`}
        </dd>
        <dd className={styles.evidence}>{copyPt.missingsRecorded}</dd>
      </div>
    </dl>
  );
}

function ClassDirectoryHeading({
  data,
  filters,
  count,
}: {
  data: Metrics | undefined;
  filters: TeacherClassFilters;
  count: number;
}): ReactElement {
  return (
    <header className={styles.summary}>
      <h2>
        {copyPt.currentClasses}
        {data && (
          <span aria-live="polite">
            {" "}
            {filters.type || filters.attention
              ? formatMessage(copyPt.formatOf3, count, data.classes.length)
              : count}
          </span>
        )}
      </h2>
      <p>{copyPt.gradesAbsencesPeriodTeachersPerformance}</p>
    </header>
  );
}

function directoryRows(
  data: Metrics | undefined,
  {
    filters,
    order,
    direction,
    currentClasses,
  }: {
    filters: TeacherClassFilters;
    order: TeacherClassOrder;
    direction: TeacherClassDirection;
    currentClasses: CurrentClass[] | undefined;
  },
): (CurrentClass | TeacherMetricClass)[] {
  if (data) {
    return orderTeacherClasses(
      filterTeacherClasses(data.classes, { students: data.students, filters }),
      { order, direction },
    );
  }
  if (filters.attention) return [];
  return (currentClasses ?? []).filter((row) => !filters.type || row.scheduleType === filters.type);
}
