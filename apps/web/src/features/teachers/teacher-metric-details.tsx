"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement, type RefObject } from "react";
import Link from "next/link";
import type { RouterOutputs } from "@lazuli/api";
import {
  Dialog,
  DialogPortal,
  DialogBackdrop,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
  DataTable,
  SegmentedControl,
  SegmentedControlItem,
  type DataTableColumn,
} from "@lazuli/ui";
import { TeacherHealthHighlights } from "./teacher-health-context";
import { HealthScoreValue } from "./health-score-value";
import styles from "./teacher-overview.module.css";
import { formatClassSchedule } from "~/features/classes/labels";
export type MetricDetail = "health" | "learning" | "attendance" | "followup";
type Metrics = RouterOutputs["teachers"]["metrics"];
type Row = {
  id: string;
  name: string;
  href?: string;
  score?: number | null;
  grades?: number | null;
  absence?: number | null;
  description: string;
};
const TITLES = {
  health: copyPt.studentsHealth,
  learning: copyPt.learning,
  attendance: copyPt.attendance,
  followup: copyPt.monitoring,
};
import { metricNumber } from "./format";
const DESCRIPTIONS: Record<MetricDetail, string> = {
  health: copyPt.averageScoresCurrentStudentsEachStudentWhenMissingData,
  learning: copyPt.gradesWithinSemesterEnrollmentPeriodActivityAreLeftOut,
  attendance: copyPt.percentagesCalculatedMinutesLessonsConfirmedAttendanceDoNotEnter,
  followup: copyPt.currentStudentsIncidentsSemesterInterventionLinkedWasItsAuthor,
};
const PAGE_SIZE = 10;
export function TeacherMetricDetails({
  data,
  detail,
  onClose,
  returnFocus,
}: {
  data: Metrics;
  detail: MetricDetail;
  onClose: () => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}): ReactElement {
  return (
    <Dialog
      open
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent className="md:max-w-4xl" finalFocus={returnFocus}>
          <DialogHeader>
            <DialogTitle>
              {TITLES[detail]} {copyPt.perClassAndStudent}
            </DialogTitle>
            <DialogDescription>{DESCRIPTIONS[detail]}</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <MetricDetailsBody data={data} detail={detail} />
          </DialogBody>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
function metricRows(
  data: Metrics,
  { detail, group }: { detail: MetricDetail; group: string },
): Row[] {
  if (detail === "followup")
    return data.occurrences.map((row) => ({
      id: row.id,
      name: row.name,
      href: `/alunos/${row.studentId}?secao=pedagogico`,
      description: `${row.title} · ${statusLabel(row.status)} · ${row.accompanied ? copyPt.withIntervention : copyPt.noIntervention}`,
    }));
  if (group === "books")
    return data.books.map((row) => ({
      id: row.id,
      name: row.name,
      grades: row.average,
      description: formatMessage(
        copyPt.formatStudentsAssessedGradesB1B2Retake,
        row.assessedStudents,
        row.studentCount,
        row.gradeCount,
        metricNumber(row.phases[0]?.average),
        metricNumber(row.phases[1]?.average),
        metricNumber(row.phases[2]?.average),
      ),
    }));
  if (group === "classes")
    return data.classes.map((row) => ({
      id: row.id,
      name:
        row.stages.join(", ") || (row.scheduleType === "PERSONALIZED" ? "PPT" : copyPt.stageTbd),
      href: `/turmas/${row.id}`,
      score: row.score,
      grades: row.grades,
      absence: row.attendance.percent,
      description: formatMessage(
        copyPt.formatStudentsOfAttendanceRecordsConfirmed,
        formatClassSchedule(row.schedule),
        row.studentCount,
        row.calls.confirmed,
        row.calls.due,
      ),
    }));
  return data.students
    .toSorted((left, right) => (left.score ?? Infinity) - (right.score ?? Infinity))
    .map((row) => ({
      id: row.id,
      name: row.name,
      href: `/alunos/${row.id}?secao=pedagogico`,
      score: row.score,
      grades: row.grades,
      absence: row.attendance.percent,
      description:
        detail === "health"
          ? formatMessage(
              copyPt.format4IndicatorsGradesLessonsIncludedInTheScore,
              row.availableIndicators,
              row.healthGradeCount,
              row.healthHeldSessions,
            )
          : formatMessage(
              copyPt.formatGradesAttendanceRecordsConfirmed,
              row.gradeCount,
              row.attendance.confirmed,
              row.attendance.due,
            ),
    }));
}

function metricColumns({
  detail,
  group,
}: {
  detail: MetricDetail;
  group: string;
}): DataTableColumn<Row>[] {
  return [
    {
      id: "name",
      header: groupLabel(group),
      width: "wide",
      cell: (row) =>
        row.href ? (
          <Link className={styles.detailLink} href={row.href}>
            {row.name}
          </Link>
        ) : (
          row.name
        ),
    },
    ...(detail === "health"
      ? [
          {
            id: "score",
            header: group === "classes" ? copyPt.averageScore : copyPt.individualScore,
            numeric: true,
            cell: (row: Row) => <HealthScoreValue value={row.score} />,
          },
        ]
      : []),
    ...(detail === "learning"
      ? [
          {
            id: "grades",
            header: copyPt.averageGrade,
            numeric: true,
            cell: (row: Row) => metricNumber(row.grades),
          },
        ]
      : []),
    ...(detail === "attendance"
      ? [
          {
            id: "absence",
            header: copyPt.absences,
            numeric: true,
            cell: (row: Row) =>
              row.absence === null || row.absence === undefined
                ? "—"
                : `${metricNumber(row.absence)}%`,
          },
        ]
      : []),
    { id: "context", header: copyPt.context, width: "wide", cell: (row) => row.description },
  ];
}

function groupLabel(group: string): string {
  if (group === "books") return copyPt.book;
  return group === "classes" ? copyPt.class : copyPt.student;
}
function statusLabel(status: string): string {
  if (status === "CLOSED") return copyPt.closed;
  return status === "FOLLOWING_UP" ? copyPt.inFollowUp : copyPt.openFeminine;
}

function MetricDetailsBody({
  data,
  detail,
}: {
  data: Metrics;
  detail: MetricDetail;
}): ReactElement {
  const [group, setGroup] = useState("classes");
  const [page, setPage] = useState(1);
  const rows = metricRows(data, { detail, group });
  return (
    <div className={styles.metricDetailsBody}>
      {detail === "health" && <TeacherHealthHighlights data={data} />}
      {detail === "learning" && data.ambiguousGrades > 0 && (
        <p>
          {data.ambiguousGrades} {copyPt.gradesWithoutUnequivocalLinkClassWereNotIncluded}
        </p>
      )}
      {detail === "attendance" && data.attendance.missingRows > 0 && (
        <p>
          {data.attendance.missingRows}{" "}
          {copyPt.individualRecordsAbsentConfirmedAttendanceRecordsWereExcludedPercentage}
        </p>
      )}
      {detail !== "followup" && (
        <SegmentedControl
          size="sm"
          value={group}
          aria-label={copyPt.groupIndicators}
          onValueChange={(value) => {
            if (value) {
              setGroup(value);
              setPage(1);
            }
          }}
        >
          {detail === "learning" && (
            <SegmentedControlItem value="books">{copyPt.perBook}</SegmentedControlItem>
          )}
          <SegmentedControlItem value="students">{copyPt.perStudent}</SegmentedControlItem>
          <SegmentedControlItem value="classes">{copyPt.perClass}</SegmentedControlItem>
        </SegmentedControl>
      )}
      <DataTable
        label={formatMessage(copyPt.formatBreakdownOf, TITLES[detail])}
        columns={metricColumns({ detail, group })}
        state={
          rows.length > 0
            ? { kind: "data", rows: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) }
            : { kind: "empty" }
        }
        pagination={{
          page,
          pageSize: PAGE_SIZE,
          totalItems: rows.length,
          pageCount: Math.max(1, Math.ceil(rows.length / PAGE_SIZE)),
          onPageChange: setPage,
        }}
        onRetry={() => {}}
        empty={{
          title: copyPt.noDataInThisClipping,
          description: copyPt.theIndicatorsWillAppearAsTheRecordsAreCompleted,
        }}
        errorTitle="Não foi possível carregar os detalhes"
      />
    </div>
  );
}
