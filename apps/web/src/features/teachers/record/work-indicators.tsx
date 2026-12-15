"use client";
import type { ReactElement } from "react";
import Link from "next/link";
import { Badge, InlineSkeleton } from "@lazuli/ui";
import { CardFailed, Stat } from "~/features/analytics/card-frame";
import cards from "~/features/analytics/cards.module.css";
import { useTweenedNumber } from "~/features/catalog-blocks/use-motion";
import { studentFollowUpHref } from "~/features/pedagogical-follow-up/student-navigation";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { ClassRows } from "./class-rows";
import {
  className,
  firstAndLast,
  hoursText,
  shortDate,
  WEEKDAYS,
  whole,
  type RecordClass,
  type TeacherRecord,
} from "./format";
import { rankedClasses, unconfirmedOf } from "./indicators";
import { StatsLoading } from "./indicators-loading";
import { useTeacherAgenda, useTeacherMonthlyHours } from "./queries";
import type { IndicatorBody } from "./student-indicators";
import styles from "./indicators.module.css";

const LAST_LESSONS = 10;
const LATEST_INCIDENTS = 4;
const FULL = 100;
const SHORT_DAY = 3;
const monthName = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" });

/** Each lesson is a mark: filled when confirmed, hollow while the attendance is missing. */
function CallStrip({ row }: { row: RecordClass }): ReactElement {
  return (
    <ol
      className={styles.strip}
      aria-label={formatMessage(
        copyPt.formatConfirmedOf,
        className(row),
        row.calls.confirmed,
        row.calls.due,
      )}
    >
      {row.lessons.slice(-LAST_LESSONS).map((lesson) => (
        <li
          key={lesson.sessionId}
          data-missing={!lesson.confirmed || undefined}
          title={formatMessage(
            lesson.confirmed ? copyPt.formatLessonConfirmed : copyPt.formatLessonUnconfirmed,
            shortDate(lesson.date),
          )}
        />
      ))}
    </ol>
  );
}

export function RecordsBody({ data, back }: IndicatorBody): ReactElement {
  const { due, confirmed } = data.calls;
  const rows = rankedClasses(
    data.classes.filter((row) => row.lessons.length > 0),
    { by: unconfirmedOf, first: "highest" },
  );
  return (
    <>
      <dl className={cards.stats}>
        <Stat
          lead
          label={copyPt.confirmedAttendanceRecords}
          value={confirmed}
          format={(value) => formatMessage(copyPt.formatOf3, whole(value), due)}
        />
        <Stat label={copyPt.unconfirmed} value={due - confirmed} format={whole} />
      </dl>
      <ClassRows rows={rows} back={back}>
        {(row) => (
          <>
            <CallStrip row={row} />
            <PendingCount count={unconfirmedOf(row)} />
          </>
        )}
      </ClassRows>
      <p className={styles.key}>
        <i data-confirmed /> {copyPt.confirmedOfTeacher} <i data-missing /> {copyPt.unconfirmed}
      </p>
    </>
  );
}

function PendingCount({ count }: { count: number }): ReactElement {
  return (
    <span className={styles.count} data-alert={count > 0 || undefined}>
      {count > 0
        ? formatMessage(count === 1 ? copyPt.formatPendingCount : copyPt.formatPendingCounts, count)
        : copyPt.upToDate}
    </span>
  );
}

function DayBar({ share }: { share: number }): ReactElement {
  const height = useTweenedNumber(share * FULL);
  return (
    <svg aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 10 100">
      <rect width="10" height={height} y={FULL - height} />
    </svg>
  );
}

export function LoadBody({ data, id }: IndicatorBody): ReactElement {
  const agenda = useTeacherAgenda(id);
  if (!agenda.data)
    return agenda.isError ? (
      <CardFailed retry={() => void agenda.refetch()} />
    ) : (
      <StatsLoading bars />
    );
  const { rows, minutes } = agenda.data;
  const days = WEEKDAYS.map(([weekday, label]) => ({
    weekday,
    label,
    minutes: rows
      .filter((row) => row.weekday === weekday)
      .reduce((sum, row) => sum + row.minutes, 0),
  })).filter((day) => day.weekday !== "SUNDAY" || day.minutes > 0);
  const busiest = Math.max(1, ...days.map((day) => day.minutes));
  return (
    <>
      <dl className={cards.stats}>
        <Stat lead label={copyPt.perWeek} value={minutes} format={hoursText} />
        <MonthStat id={id} through={data.through} />
      </dl>
      <ul className={styles.days}>
        {days.map((day) => (
          <li key={day.weekday} data-empty={day.minutes === 0 || undefined}>
            <span aria-hidden="true">{day.minutes > 0 && hoursText(day.minutes)}</span>
            <DayBar share={day.minutes / busiest} />
            <small aria-hidden="true">{day.label.slice(0, SHORT_DAY)}</small>
            <span className="sr-only">
              {formatMessage(copyPt.formatLabelled, day.label, hoursText(day.minutes))}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** The month is a second reading: when it fails the week still answers the question. */
function MonthStat({ id, through }: { id: string; through: string }): ReactElement | null {
  const month = useTeacherMonthlyHours(id);
  const label = formatMessage(copyPt.formatGivenIn, monthName.format(new Date(through)));
  if (month.isError && !month.data) return null;
  if (!month.data)
    return (
      <div className={cards.stat}>
        <dt>{label}</dt>
        <dd>
          <InlineSkeleton className="w-24" />
        </dd>
        <dd>{copyPt.onlyConfirmedCallsCount}</dd>
      </div>
    );
  const { plannedMinutes, completedMinutes } = month.data;
  return (
    <Stat
      label={label}
      value={completedMinutes}
      format={(value) =>
        formatMessage(copyPt.formatOf3, hoursText(value), hoursText(plannedMinutes))
      }
      detail={copyPt.onlyConfirmedCallsCount}
    />
  );
}

export function OccurrencesBody({ data }: IndicatorBody): ReactElement {
  const open = data.occurrences.filter((row) => row.status !== "CLOSED");
  return (
    <>
      <dl className={cards.stats}>
        <Stat lead label={copyPt.outstanding} value={open.length} format={whole} />
        <Stat
          label={copyPt.openWithIntervention}
          value={open.filter((row) => row.accompanied).length}
          format={whole}
        />
        <Stat label={copyPt.inThePeriod} value={data.occurrences.length} format={whole} />
      </dl>
      <ul className={styles.notes}>
        {data.occurrences.slice(0, LATEST_INCIDENTS).map((row) => (
          <li key={row.id}>
            <p>
              <Link href={studentFollowUpHref(row.studentId, { kind: "occurrence", id: row.id })}>
                {firstAndLast(row.name)}
              </Link>
              <small>{row.title}</small>
            </p>
            <time dateTime={row.date ?? undefined}>{row.date && shortDate(row.date)}</time>
            <IncidentState row={row} />
          </li>
        ))}
      </ul>
    </>
  );
}

function IncidentState({ row }: { row: TeacherRecord["occurrences"][number] }): ReactElement {
  if (row.status === "CLOSED") return <Badge variant="neutral">{copyPt.closed}</Badge>;
  return row.accompanied ? (
    <Badge variant="info">{copyPt.withIntervention}</Badge>
  ) : (
    <Badge variant="warning">{copyPt.noIntervention}</Badge>
  );
}
