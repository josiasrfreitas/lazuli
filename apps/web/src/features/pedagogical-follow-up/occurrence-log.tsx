"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, NotebookPen } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import { Badge, type BadgeVariant, Button, EmptyState } from "@lazuli/ui";
import { CATEGORY, OCCURRENCE_STATUS } from "./shared";
import { teacherFollowUpHref } from "./student-navigation";
import styles from "./occurrence-log.module.css";

const ISO_DATE_LENGTH = 10;

type OccurrenceRow = RouterOutputs["occurrences"]["list"]["rows"][number];
type InterventionRow = RouterOutputs["interventions"]["list"]["rows"][number];

export const STATUS_BADGE: Record<OccurrenceRow["status"], BadgeVariant> = {
  OPEN: "warning",
  FOLLOWING_UP: "info",
  CLOSED: "neutral",
};

const monthFormatter = new Intl.DateTimeFormat("pt-BR", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const dayFormatter = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", timeZone: "UTC" });
const shortMonthFormatter = new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" });

export function occurrenceEventDate(row: OccurrenceRow): Date {
  return row.classSession?.date ?? row.occurredOn ?? row.createdAt;
}
function monthLabel(date: Date): string {
  const label = monthFormatter.format(date);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** Groups rows already ordered by event date under month headings, register style. */
function byMonth<Row>(rows: Row[], dateOf: (row: Row) => Date): [string, Row[]][] {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const key = monthLabel(dateOf(row));
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups];
}

export function OccurrenceLogList({ rows }: { rows: OccurrenceRow[] }): ReactNode {
  return (
    <div className={styles.months}>
      {byMonth(rows, occurrenceEventDate).map(([month, items]) => (
        <section key={month} className={styles.month} aria-label={month}>
          <h2 className={styles.monthTitle}>{month}</h2>
          <ul className={styles.rows}>
            {items.map((row) => (
              <li key={row.id}>
                <OccurrenceLogRow row={row} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function OccurrenceLogRow({ row }: { row: OccurrenceRow }): ReactNode {
  const date = occurrenceEventDate(row);
  return (
    <Link
      href={teacherFollowUpHref(row.studentId, { kind: "occurrence", id: row.id })}
      className={styles.row}
    >
      <DateMark date={date} />
      <span className={styles.rowBody}>
        <span className={styles.rowTitle}>{row.title}</span>
        <span className={styles.rowMeta}>
          {row.student.fullName}
          <span aria-hidden="true"> · </span>
          <span className={styles.nowrap}>
            {row.classSession?.class.portalClassName ?? copyPt.outOfLesson}
          </span>
        </span>
        <span className={styles.rowBadges}>
          <Badge variant="neutral">{CATEGORY[row.category]}</Badge>
          <Badge variant={STATUS_BADGE[row.status]}>{OCCURRENCE_STATUS[row.status]}</Badge>
        </span>
      </span>
      <ChevronRight aria-hidden="true" className={styles.chevron} />
    </Link>
  );
}

function DateMark({ date }: { date: Date }): ReactNode {
  return (
    <time className={styles.date} dateTime={date.toISOString().slice(0, ISO_DATE_LENGTH)}>
      <span className={styles.day}>{dayFormatter.format(date)}</span>
      <span className={styles.monthShort}>{shortMonthFormatter.format(date).replace(".", "")}</span>
    </time>
  );
}

export function InterventionLogList({ rows }: { rows: InterventionRow[] }): ReactNode {
  return (
    <div className={styles.months}>
      {byMonth(rows, (row) => row.performedOn).map(([month, items]) => (
        <section key={month} className={styles.month} aria-label={month}>
          <h2 className={styles.monthTitle}>{month}</h2>
          <ul className={styles.rows}>
            {items.map((row) => (
              <li key={row.id}>
                <Link
                  href={teacherFollowUpHref(row.studentId, { kind: "intervention", id: row.id })}
                  className={styles.row}
                >
                  <DateMark date={row.performedOn} />
                  <span className={styles.rowBody}>
                    <span className={styles.rowTitle}>{row.title}</span>
                    <span className={styles.rowMeta}>
                      {row.student.fullName}
                      <span aria-hidden="true"> · </span>
                      {row._count.occurrences === 1
                        ? copyPt.value1ConnectedIncident
                        : formatMessage(copyPt.formatLinkedIncidents, row._count.occurrences)}
                    </span>
                  </span>
                  <ChevronRight aria-hidden="true" className={styles.chevron} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function LogEmpty({
  filtered,
  kind,
  action,
}: {
  filtered: boolean;
  kind: "occurrence" | "intervention";
  action?: ReactNode;
}): ReactNode {
  if (kind === "intervention")
    return (
      <EmptyState
        icon={<NotebookPen />}
        title={filtered ? copyPt.noInterventionFound : copyPt.noInterventionWithYou}
        description={
          filtered
            ? copyPt.adjustTheSearchToSeeOtherInterventions
            : copyPt.whenCoordinationAssignsInterventionYouSheShowUpHere
        }
      />
    );
  return (
    <EmptyState
      icon={<NotebookPen />}
      title={filtered ? copyPt.noIncidentWithTheseFilters : copyPt.noIncidentsRecorded}
      description={
        filtered
          ? copyPt.cleanTheFiltersOrSearchForAnotherStudent
          : copyPt.recordWhatHappensLessonAttendanceOrHereAnyTime
      }
      action={action}
    />
  );
}

export function LogPagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (value: number) => void;
}): ReactNode {
  if (total <= pageSize) return null;
  const last = Math.ceil(total / pageSize);
  return (
    <nav className={styles.pagination} aria-label={copyPt.pages}>
      <Button
        variant="secondary"
        size="icon-lg"
        aria-label={copyPt.previousPage}
        disabled={page === 1}
        onClick={() => onPage(page - 1)}
      >
        <ChevronLeft aria-hidden="true" />
      </Button>
      <span className={styles.pageLabel}>
        {copyPt.page} {page} {copyPt.of} {last}
      </span>
      <Button
        variant="secondary"
        size="icon-lg"
        aria-label={copyPt.nextPage}
        disabled={page >= last}
        onClick={() => onPage(page + 1)}
      >
        <ChevronRight aria-hidden="true" />
      </Button>
    </nav>
  );
}
