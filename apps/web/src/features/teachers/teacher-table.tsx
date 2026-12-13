"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { trpc } from "~/lib/trpc";

import { IntentLink } from "~/components/intent-link";
import type { RouterOutputs } from "@lazuli/api";
import { Badge, DataTable, type DataTableColumn, type DataTableState } from "@lazuli/ui";
import { tablePaginationPropsFor, type UrlPagination } from "~/lib/pagination";
import { hoursLabel } from "./format";
import { HealthScoreValue } from "./health-score-value";
import styles from "./teacher-table.module.css";
import { TeacherStatus } from "./teacher-status";

const SCORE_STALE_MS = 60_000;
const ISO_DATE_LENGTH = 10;
const MONTH_START = 5;
const MONTH_END = 7;
const YEAR_END = 4;

export function TeacherTable({
  data,
  isError,
  isFetching,
  filtered,
  pagination,
  href,
  onOpen,
  onRetry,
}: TeacherTableInput): ReactElement {
  const ids = data?.rows.map((row) => row.id) ?? [];
  const scores = trpc.teachers.listScores.useQuery(
    { ids },
    { enabled: ids.length > 0, staleTime: SCORE_STALE_MS },
  );
  return (
    <DataTable
      label={copyPt.teachers}
      loadingRows={pagination.pageSize}
      columns={teacherColumns({
        href,
        onOpen,
        today: data?.today ?? "",
        score: (id) => scoreLabel(scores, id),
      })}
      state={teacherTableState({ data, isError, filtered })}
      onRowClick={(row) => onOpen(row.id)}
      onRetry={onRetry}
      updating={isFetching}
      errorTitle="Não foi possível carregar os docentes"
      empty={{
        title: copyPt.noRegisteredTeacher,
        description: copyPt.staffMembersMarkActAsTeacherPersonsRegistration,
      }}
      pagination={{
        ...tablePaginationPropsFor(pagination, data),
        itemLabel: { singular: "docente", plural: "docentes" },
      }}
    />
  );
}

function scoreLabel(
  query: { isError: boolean; data: Record<string, number | null> | undefined },
  id: string,
): ReactElement | string {
  if (query.isError) return copyPt.unavailable;
  if (!query.data) return "…";
  const value = query.data[id];
  return typeof value === "number" ? <HealthScoreValue value={value} /> : copyPt.noData;
}

type TeacherRow = RouterOutputs["teachers"]["list"]["rows"][number];
function teacherTableState({
  data,
  isError,
  filtered,
}: TeacherTableStateInput): DataTableState<TeacherRow> {
  if (isError) return { kind: "error" };
  if (!data) return { kind: "loading" };
  if (data.rows.length > 0) return { kind: "data", rows: data.rows };
  return { kind: filtered ? "noResults" : "empty" };
}
const appointmentHoursColumn: DataTableColumn<TeacherRow> = {
  id: "appointmentHours",
  header: <span className="whitespace-normal">{copyPt.hoursOfAppointment}</span>,
  width: "standard",
  cell: (row) => (
    <div
      className="grid gap-1"
      title={copyPt.hoursTaughtWithCompletedRecordsScheduledHoursThisMonth}
    >
      <span className="font-numeric tabular-nums">
        {hoursLabel(row.appointmentHours.completedMinutes)} /{" "}
        {hoursLabel(row.appointmentHours.plannedMinutes)} {copyPt.h}
      </span>
    </div>
  ),
};

function teacherColumns({
  href,
  onOpen,
  today,
  score,
}: TeacherColumnsInput): DataTableColumn<TeacherRow>[] {
  return [
    {
      id: "name",
      header: copyPt.teacher,
      width: "medium",
      cell: (row) => (
        <IntentLink
          href={href(row.id)}
          onNavigate={(event) => {
            event.preventDefault();
            onOpen(row.id);
          }}
          title={row.name}
          className="block truncate font-medium underline-offset-4 hover:underline"
        >
          {row.name}
        </IntentLink>
      ),
    },
    {
      id: "email",
      header: copyPt.email,
      width: "medium",
      cell: (row) => (
        <span title={row.email} className="block truncate text-muted-foreground">
          {row.email}
        </span>
      ),
    },
    {
      id: "classes",
      header: copyPt.classes,
      width: "narrow",
      numeric: true,
      cell: (row) => (
        <span
          className="font-numeric tabular-nums"
          title={copyPt.currentClassesUnderTheResponsibilityOfTheTeacher}
        >
          {row.classCount}
        </span>
      ),
    },
    {
      id: "score",
      header: <span className="whitespace-normal">{copyPt.averageScore}</span>,
      width: "standard",
      numeric: true,
      cell: (row) => score(row.id),
    },
    monthlyHoursColumn(today),
    appointmentHoursColumn,
    {
      id: "activity",
      header: copyPt.assignment,
      width: "narrow",
      cell: (row) => <TeacherStatus departure={row.teacherProfile?.departureDate} today={today} />,
    },
    {
      id: "access",
      header: <span className="whitespace-normal">{copyPt.accessToTheSystem}</span>,
      width: "standard",
      cell: (row) => <TeacherAccess row={row} today={today} />,
    },
  ];
}
function TeacherAccess({ row, today }: TeacherAccessInput): ReactElement {
  const enabled =
    row.isEnabled &&
    (row.role === "ADMIN" ||
      row.role === "SYSTEM_ADMIN" ||
      !row.teacherProfile?.departureDate ||
      row.teacherProfile.departureDate.toISOString().slice(0, ISO_DATE_LENGTH) > today);
  return (
    <Badge variant={enabled ? "success" : "neutral"}>
      {enabled ? copyPt.enabled : copyPt.unenabled}
    </Badge>
  );
}

type TeacherTableInput = {
  data: RouterOutputs["teachers"]["list"] | undefined;
  isError: boolean;
  isFetching: boolean;
  filtered: boolean;
  pagination: UrlPagination;
  href: (id: string) => string;
  onOpen: (id: string) => void;
  onRetry: () => void;
};
type TeacherTableStateInput = {
  data: RouterOutputs["teachers"]["list"] | undefined;
  isError: boolean;
  filtered: boolean;
};
type TeacherColumnsInput = {
  onOpen: (id: string) => void;
  score: (id: string) => ReactElement | string;
  href: (id: string) => string;
  today: string;
};
type TeacherAccessInput = { row: TeacherRow; today: string };

function monthlyHoursColumn(today: string): DataTableColumn<TeacherRow> {
  return {
    id: "monthlyHours",
    header: (
      <span className={styles.hoursHeader}>
        {copyPt.hours} {today.slice(MONTH_START, MONTH_END)}/{today.slice(0, YEAR_END)}
      </span>
    ),
    width: "standard",
    cell: (row) => (
      <div
        className={styles.hours}
        title={copyPt.hoursTaughtWithCompletedRecordsScheduledHoursThisMonth}
      >
        <span className="font-numeric tabular-nums">
          {hoursLabel(row.monthlyHours.completedMinutes)} /{" "}
          {hoursLabel(row.monthlyHours.plannedMinutes)} {copyPt.h}
        </span>
        <progress
          className={styles.progress}
          aria-label={copyPt.progressOfHoursInTheMonth}
          max={row.monthlyHours.plannedMinutes || 1}
          value={Math.min(row.monthlyHours.completedMinutes, row.monthlyHours.plannedMinutes)}
        />
      </div>
    ),
  };
}
