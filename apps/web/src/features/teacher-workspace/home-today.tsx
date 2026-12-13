"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import Link from "next/link";
import { ArrowRight, CalendarDays, ClipboardCheck, MapPin, Video } from "lucide-react";
import { Badge, InlineSkeleton } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { trpc } from "~/lib/trpc";
import { Panel } from "./kit/kit";
import styles from "./home.module.css";

type Agenda = RouterOutputs["teacherWorkspace"]["agenda"];
type Lesson = Agenda["lessons"][number];
type Entry = {
  id: string;
  kind: "lesson" | "appointment" | "experimental";
  title: string;
  context: string;
  startTime: string;
  endTime: string;
  href: string;
  lesson?: Lesson;
};

const REFRESH_MS = 60_000;
const clockFormatter = new Intl.DateTimeFormat("pt-BR", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "America/Sao_Paulo",
});

/** "HH:MM" in São Paulo, comparable with lesson times. */
function schoolClock(now = new Date()): string {
  return clockFormatter.format(now);
}

export function chamadaHref(sessionId: string): string {
  return `/professor/agenda/${sessionId}/chamada`;
}

function entries(agenda: Agenda): Entry[] {
  const lessons: Entry[] = agenda.lessons
    .filter((row) => row.state !== "CANCELLED")
    .map((row) => ({
      id: row.id,
      kind: "lesson",
      title: row.className,
      context: [row.stageName, row.format === "ONLINE" ? copyPt.online : copyPt.inPerson]
        .filter(Boolean)
        .join(" · "),
      startTime: row.startTime,
      endTime: row.endTime,
      href: chamadaHref(row.id),
      lesson: row,
    }));
  const appointments: Entry[] = agenda.appointments
    .filter((row) => row.status !== "CANCELLED")
    .map((row) => ({
      id: row.id,
      kind: "appointment",
      title: row.student.name,
      context: copyPt.service,
      startTime: row.startTime,
      endTime: row.endTime,
      href: `/professor/atendimentos?encontro=${row.id}`,
    }));
  const experiments: Entry[] = agenda.experiments.map((row) => ({
    id: row.id,
    kind: "experimental",
    title: row.candidate.fullName,
    context: row.kind === "PLACEMENT" ? copyPt.placementTest : copyPt.trialLesson,
    startTime: row.startTime,
    endTime: row.endTime,
    href: `/professor/experimentais?encontro=${row.id}`,
  }));
  return [...lessons, ...appointments, ...experiments].toSorted((left, right) =>
    left.startTime.localeCompare(right.startTime),
  );
}

/** The lesson happening now, else the next one, else the last one still waiting for a call. */
function focusLesson(rows: Entry[], clock: string): Entry | undefined {
  const lessons = rows.filter((row) => row.kind === "lesson");
  return (
    lessons.find((row) => row.startTime <= clock && clock < row.endTime) ??
    lessons.find((row) => row.startTime > clock) ??
    lessons.findLast((row) => row.lesson?.state === "PENDING")
  );
}

export function HomeToday({ date }: { date: string }): ReactElement {
  const query = trpc.teacherWorkspace.agenda.useQuery(
    { date },
    { refetchInterval: REFRESH_MS, refetchOnMount: "always" },
  );
  if (query.isPending) return <TodaySkeleton />;
  if (query.isError)
    return (
      <Panel title={copyPt.today}>
        <p className={styles.quiet} role="alert">
          {copyPt.weCouldnTLoadTodaysLessons}{" "}
          <button
            type="button"
            className={styles.inlineAction}
            onClick={() => void query.refetch()}
          >
            {copyPt.tryAgain2}
          </button>
        </p>
      </Panel>
    );
  const rows = entries(query.data);
  const clock = schoolClock();
  const focus = focusLesson(rows, clock);
  const others = rows.filter((row) => row !== focus);
  if (rows.length === 0)
    return (
      <Panel title={copyPt.today} description={copyPt.noLessonsNoAppointmentsOnYourSchedule}>
        <Link href="/professor/agenda" className={styles.inlineLink}>
          <CalendarDays aria-hidden="true" className="size-4" />
          {copyPt.openWeeksSchedule}
        </Link>
      </Panel>
    );
  return (
    <section className={styles.today} aria-labelledby="teacher-today-title">
      <h2 id="teacher-today-title" className="sr-only">
        {copyPt.today}
      </h2>
      {focus?.lesson && <FocusLesson entry={focus} lesson={focus.lesson} clock={clock} />}
      {others.length > 0 && (
        <ul className={styles.todayList} aria-label={copyPt.otherCommitmentsToday}>
          {others.map((row) => (
            <li key={`${row.kind}-${row.id}`}>
              <Link href={row.href} className={styles.todayRow}>
                <span className={styles.todayTime}>
                  {row.startTime}
                  <span>{row.endTime}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <strong>{row.title}</strong>
                  <span>{row.context}</span>
                </span>
                <EntryBadge entry={row} clock={clock} />
                <ArrowRight aria-hidden="true" className={`size-4 ${styles.todayArrow}`} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function FocusLesson({
  entry,
  lesson,
  clock,
}: {
  entry: Entry;
  lesson: Lesson;
  clock: string;
}): ReactElement {
  const live = lesson.startTime <= clock && clock < lesson.endTime;
  const recorded = lesson.state === "RECORDED";
  const FormatIcon = lesson.format === "ONLINE" ? Video : MapPin;
  const label = focusLabel({ live, upcoming: lesson.startTime > clock });
  return (
    <article className={styles.focus} aria-label={`${label}: ${lesson.className}`}>
      <div className={styles.focusMeta}>
        <span className={styles.focusLabel} data-live={live || undefined}>
          {live && <span className={styles.pulse} aria-hidden="true" />}
          {label}
        </span>
        <span className={styles.focusTime}>
          {lesson.startTime}–{lesson.endTime}
        </span>
      </div>
      <h3 className={styles.focusTitle}>{lesson.className}</h3>
      <p className={styles.focusContext}>
        <FormatIcon aria-hidden="true" className="size-3.5" />
        {entry.context}
      </p>
      <Link href={entry.href} className={styles.focusAction}>
        <ClipboardCheck aria-hidden="true" className="size-5" />
        {recorded ? copyPt.reviewAttendance : copyPt.makeAttendance}
      </Link>
    </article>
  );
}

function EntryBadge({ entry, clock }: { entry: Entry; clock: string }): ReactElement | null {
  if (entry.kind !== "lesson") return <Badge variant="info">{entry.context}</Badge>;
  const state = entry.lesson?.state;
  if (state === "RECORDED") return <Badge variant="success">{copyPt.registered}</Badge>;
  if (entry.endTime <= clock || state === "PENDING")
    return <Badge variant="warning">{copyPt.attendanceNotTaken}</Badge>;
  return <Badge variant="neutral">{copyPt.scheduledFeminine}</Badge>;
}

function TodaySkeleton(): ReactElement {
  return (
    <div
      className={styles.focus}
      role="status"
      aria-busy="true"
      aria-label={copyPt.loadingLessonsToday}
    >
      <InlineSkeleton className="h-4 w-24 rounded-sm" />
      <InlineSkeleton className="h-7 w-48 rounded-sm" />
      <InlineSkeleton className="h-12 w-full rounded-lg" />
    </div>
  );
}

function focusLabel({ live, upcoming }: { live: boolean; upcoming: boolean }): string {
  if (live) return copyPt.now;
  return upcoming ? copyPt.nextLesson : copyPt.waitingAttendance;
}
