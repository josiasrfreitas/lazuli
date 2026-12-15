"use client";
import { useRef, type ReactElement } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, Check, ClipboardX } from "lucide-react";
import { Badge, Button, InlineSkeleton } from "@lazuli/ui";
import { cn } from "@lazuli/ui/lib/utils";
import { StudentAvatar } from "~/components/student-avatar";
import { PASS } from "~/features/assessments/shared";
import motion from "~/features/catalog-blocks/motion.module.css";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { ClassProgress, ClassUnits, PresenceBar } from "./class-meters";
import { classAlerts, unconfirmedText, type ClassStudent, type ClassView } from "./class-model";
import {
  classHref,
  classTitle,
  percent,
  scheduleText,
  shortLessonDate,
  studentCount,
  whole,
  type RecordClass,
} from "./format";
import { RecordPanel } from "./panel";
import { ClassType, Reading } from "./reading";
import { useOverflow } from "./use-overflow";
import styles from "./class-room.module.css";

const RECENT_LESSONS = 6;
const LOADING_ROWS = ["first", "second", "third", "fourth", "fifth", "sixth"];

/** One class: its last lessons and its students first, the grades and the semester below. */
export function ClassRoom({
  view,
  back,
  alone,
  onWeek,
}: {
  view: ClassView;
  back: string;
  /** Without a selector above, the timetable is said here. */
  alone: boolean;
  onWeek: () => void;
}): ReactElement {
  const { row } = view;
  const alerts = classAlerts(row);
  return (
    <section className={cn(styles.room, motion.stagger)} aria-label={classTitle(row)}>
      <RoomHeader {...{ view, back, alone, onWeek }} />
      <div className={styles.columns}>
        <RecordPanel
          heading="h3"
          title={copyPt.recentLessons}
          aside={
            <span data-alert={view.unconfirmed > 0 || undefined}>
              {view.unconfirmed > 0
                ? unconfirmedText(view.unconfirmed)
                : row.lessons.length > 0 && copyPt.attendanceUpToDate}
            </span>
          }
        >
          <RecentLessons key={row.id} row={row} back={back} />
        </RecordPanel>
        <RecordPanel
          heading="h3"
          title={copyPt.students}
          aside={<span>{copyPt.lowestScoreFirst}</span>}
        >
          <StudentList key={row.id} students={view.students} />
        </RecordPanel>
      </div>
      <div className={styles.columns}>
        <RecordPanel
          heading="h3"
          title={copyPt.gradesPerUnit}
          aside={<span>{formatMessage(copyPt.formatCutAt, PASS)}</span>}
        >
          <ClassUnits row={row} />
        </RecordPanel>
        <RecordPanel
          heading="h3"
          title={copyPt.classProgress}
          aside={
            <span className={styles.presenceTotal}>
              {copyPt.attendance3}
              <Reading value={row.presence.average} format={percent} alert={alerts.presence} />
            </span>
          }
        >
          <ClassProgress calendar={row.calendar} />
        </RecordPanel>
      </div>
    </section>
  );
}

function RoomHeader({
  view: { row, nextText },
  back,
  alone,
  onWeek,
}: {
  view: ClassView;
  back: string;
  alone: boolean;
  onWeek: () => void;
}): ReactElement {
  return (
    <header className={styles.header}>
      <div key={row.id} className={motion.fade}>
        <h2>
          {classTitle(row)}
          <ClassType row={row} />
        </h2>
        <p>
          {alone && `${scheduleText(row.schedule) || copyPt.timetableNotSet} · `}
          {studentCount(row.studentCount)}
          {" · "}
          <strong>
            {nextText ? formatMessage(copyPt.formatNextIs, nextText) : copyPt.noLessonScheduled}
          </strong>
        </p>
      </div>
      <Button size="sm" variant="secondary" onClick={onWeek}>
        <CalendarDays aria-hidden="true" /> {copyPt.viewWeek}
      </Button>
      <Button
        size="sm"
        nativeButton={false}
        render={<Link href={classHref(row.id, { voltar: back })} />}
      >
        {copyPt.openClass} <ArrowUpRight aria-hidden="true" />
      </Button>
    </header>
  );
}

/** The last lessons, newest first: was the call made, and who was there. */
function RecentLessons({ row, back }: { row: RecordClass; back: string }): ReactElement {
  const lessons = row.lessons.slice(-RECENT_LESSONS).toReversed();
  if (lessons.length === 0)
    return <p className={cn(styles.quiet, motion.enter)}>{copyPt.noLessonGivenYet}</p>;
  return (
    <ol className={cn(styles.lessons, motion.stagger)}>
      {lessons.map((lesson) => (
        <li key={lesson.sessionId} data-missing={!lesson.confirmed || undefined}>
          <time dateTime={lesson.date}>{shortLessonDate(lesson.date)}</time>
          {lesson.confirmed ? (
            <>
              <PresenceBar marked={lesson.marked} absent={lesson.absent} />
              <span>{presenceText(lesson)}</span>
              <Check aria-label={copyPt.confirmedOfTeacher} />
            </>
          ) : (
            <>
              <strong>{copyPt.callUnconfirmed}</strong>
              <Link
                href={classHref(row.id, { secao: "aulas", aula: lesson.sessionId, voltar: back })}
              >
                {copyPt.viewLesson}
              </Link>
              <ClipboardX aria-hidden="true" />
            </>
          )}
        </li>
      ))}
    </ol>
  );
}

function presenceText({ marked, absent }: RecordClass["lessons"][number]): string {
  if (marked === 0) return copyPt.indicatorWithoutData;
  if (absent === 0) return copyPt.everyonePresent;
  return formatMessage(
    absent === 1 ? copyPt.formatAbsenceCount : copyPt.formatAbsencesCount,
    absent,
  );
}

/** Everyone in the class, scrolling inside the card so the page keeps its height. */
function StudentList({ students }: { students: ClassStudent[] }): ReactElement {
  const list = useRef<HTMLUListElement>(null);
  const hidden = useOverflow(list, "y");
  if (students.length === 0)
    return <p className={cn(styles.quiet, motion.enter)}>{copyPt.noStudentInThisClass}</p>;
  return (
    <div className={styles.people}>
      <ul
        ref={list}
        className={motion.stagger}
        data-before={hidden.before || undefined}
        data-after={hidden.after || undefined}
      >
        {students.map((student) => (
          <StudentRow key={student.id} student={student} />
        ))}
      </ul>
    </div>
  );
}

function StudentRow({ student }: { student: ClassStudent }): ReactElement {
  const { id, name, level, reason, score } = student;
  return (
    <li>
      <Link href={`/alunos/${id}?secao=pedagogico`}>
        <StudentAvatar name={name} size="sm" colorKey={id} />
        <span>
          <strong>{name}</strong>
          {reason && <small>{reason}</small>}
        </span>
        {level === "PRIORITY" && <Badge variant="destructive">{copyPt.priorityOfTeacher}</Badge>}
        {level === "ATTENTION" && <Badge variant="warning">{copyPt.attention}</Badge>}
        <span className={styles.score}>
          <Reading label={copyPt.analyticsScoreColumn} value={score} format={whole} />
        </span>
      </Link>
    </li>
  );
}

/** The same panels and line heights. */
export function ClassRoomLoading(): ReactElement {
  return (
    <div className={styles.room}>
      <div className={styles.header}>
        <div>
          <h2>
            <InlineSkeleton className="w-40" />
          </h2>
          <p>
            <InlineSkeleton className="w-72 max-w-full" />
          </p>
        </div>
        <InlineSkeleton shape="block" className="h-8 w-28" />
        <InlineSkeleton shape="block" className="h-8 w-28" />
      </div>
      <div className={styles.columns}>
        {[copyPt.recentLessons, copyPt.students].map((title) => (
          <RecordPanel key={title} heading="h3" title={title} busy>
            <ol className={styles.lessons}>
              {LOADING_ROWS.map((key) => (
                <li key={key} data-loading>
                  <InlineSkeleton className="w-full" />
                </li>
              ))}
            </ol>
          </RecordPanel>
        ))}
      </div>
      <div className={styles.columns}>
        {[copyPt.gradesPerUnit, copyPt.classProgress].map((title) => (
          <RecordPanel key={title} heading="h3" title={title} busy>
            <InlineSkeleton className="w-full" />
            <InlineSkeleton className="w-2/3" />
          </RecordPanel>
        ))}
      </div>
    </div>
  );
}
