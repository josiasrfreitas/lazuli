"use client";
import type { ReactElement } from "react";
import { Badge } from "@lazuli/ui";
import { Stat } from "~/features/analytics/card-frame";
import cards from "~/features/analytics/cards.module.css";
import { useTweenedNumber } from "~/features/catalog-blocks/use-motion";
import { summaryOf } from "./analytics";
import { ClassRows } from "./class-rows";
import {
  capital,
  classTitle,
  firstAndLast,
  hours,
  minutesOf,
  plural,
  shortDate,
  shortDay,
  whole,
} from "./format";
import { pendingLessons, type ClassRow, type Teacher } from "./model";
import styles from "./analytics.module.css";

const LAST_LESSONS = 10;

/** Each lesson is a mark: filled when confirmed, hollow when the call is still missing. */
function CallStrip({ row }: { row: ClassRow }): ReactElement {
  const shown = row.lessons.slice(-LAST_LESSONS);
  const missing = pendingLessons(row).length;
  return (
    <ol
      className={styles.strip}
      aria-label={`${classTitle(row)}: ${row.lessons.length - missing} de ${row.lessons.length} confirmadas`}
    >
      {shown.map((lesson) => (
        <li
          key={lesson.date}
          data-missing={!lesson.confirmed || undefined}
          title={`${shortDate(lesson.date)}: ${lesson.confirmed ? "confirmada" : "sem confirmar"}`}
        />
      ))}
    </ol>
  );
}

export function RecordsBody({ teacher }: { teacher: Teacher }): ReactElement {
  const { due, confirmed } = summaryOf(teacher);
  const rows = teacher.classes
    .filter((row) => row.lessons.length > 0)
    .toSorted((left, right) => pendingLessons(right).length - pendingLessons(left).length);
  return (
    <>
      <dl className={cards.stats}>
        <Stat
          lead
          label="Chamadas confirmadas"
          value={confirmed}
          format={(value) => `${whole(value)} de ${due}`}
        />
        <Stat label="Sem confirmar" value={due - confirmed} format={whole} />
      </dl>
      <ClassRows rows={rows}>
        {(row) => (
          <>
            <CallStrip row={row} />
            <span className={styles.count} data-alert={pendingLessons(row).length > 0 || undefined}>
              {pendingLessons(row).length > 0
                ? plural(pendingLessons(row).length, "pendente", "pendentes")
                : "Em dia"}
            </span>
          </>
        )}
      </ClassRows>
      <p className={styles.key}>
        <i data-confirmed /> Confirmada <i data-missing /> Sem confirmar
      </p>
    </>
  );
}

const WEEK = [1, 2, 3, 4, 5, 6];

function DayBar({ share }: { share: number }): ReactElement {
  const height = useTweenedNumber(share * 100);
  return (
    <svg aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 10 100">
      <rect width="10" height={height} y={100 - height} />
    </svg>
  );
}

export function LoadBody({ teacher }: { teacher: Teacher }): ReactElement {
  const { weekMinutes } = summaryOf(teacher);
  const slots = teacher.classes.flatMap((row) => row.slots);
  const days = WEEK.map((weekday) => {
    const own = slots.filter((slot) => slot.weekday === weekday);
    return {
      weekday,
      lessons: own.length,
      minutes: own.reduce((sum, slot) => sum + minutesOf(slot), 0),
    };
  });
  const busiest = Math.max(...days.map((day) => day.minutes));
  const { planned, completed } = teacher.month;
  return (
    <>
      <dl className={cards.stats}>
        <Stat lead label="Por semana" value={weekMinutes} format={hours} />
        <Stat
          label="Dadas em dezembro"
          value={completed}
          format={(value) => `${hours(value)} de ${hours(planned)}`}
          detail="Só conta chamada confirmada"
        />
      </dl>
      <ul className={styles.days}>
        {days.map((day) => (
          <li key={day.weekday} data-empty={day.minutes === 0 || undefined}>
            <span>{day.minutes > 0 ? hours(day.minutes) : ""}</span>
            <DayBar share={busiest > 0 ? day.minutes / busiest : 0} />
            <small>
              {capital(shortDay(day.weekday))}
              <span className="sr-only">
                : {plural(day.lessons, "aula", "aulas")}, {hours(day.minutes)}
              </span>
            </small>
          </li>
        ))}
      </ul>
    </>
  );
}

export function OccurrencesBody({ teacher }: { teacher: Teacher }): ReactElement {
  const open = teacher.occurrences.filter((row) => row.open);
  return (
    <>
      <dl className={cards.stats}>
        <Stat lead label="Em aberto" value={open.length} format={whole} />
        <Stat
          label="Abertas com intervenção"
          value={open.filter((row) => row.accompanied).length}
          format={whole}
        />
        <Stat label="No período" value={teacher.occurrences.length} format={whole} />
      </dl>
      <ul className={styles.notes}>
        {teacher.occurrences.slice(0, 4).map((row) => (
          <li key={row.id}>
            <p>
              <a href={`#${row.studentId}`}>{firstAndLast(row.studentName)}</a>
              <small>{row.title}</small>
            </p>
            <time dateTime={row.date}>{shortDate(row.date)}</time>
            <OccurrenceState open={row.open} accompanied={row.accompanied} />
          </li>
        ))}
      </ul>
    </>
  );
}

function OccurrenceState({
  open,
  accompanied,
}: {
  open: boolean;
  accompanied: boolean;
}): ReactElement {
  if (!open) return <Badge variant="neutral">Encerrada</Badge>;
  return accompanied ? (
    <Badge variant="info">Com intervenção</Badge>
  ) : (
    <Badge variant="warning">Sem intervenção</Badge>
  );
}
