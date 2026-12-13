"use client";
import copyPt from "../../i18n/pt";
import { useEffect, useState, type ReactElement } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { trpc } from "~/lib/trpc";
import { monday, schoolToday, shiftDate } from "./calendar-model";
import styles from "./teacher-now-lesson.module.css";

type Lesson = RouterOutputs["classRecords"]["list"][number];
const LAST_WEEKDAY = 6;
const MINUTE_MS = 60_000;
const OPENS_BEFORE_MINUTES = 15;
const MINUTES_PER_HOUR = 60;

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/Sao_Paulo",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function minutesOf(time: string): number {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return hours * MINUTES_PER_HOUR + minutes;
}

function useSchoolMinutes(): number {
  const [now, setNow] = useState(() => minutesOf(clock.format(new Date())));
  useEffect(() => {
    const timer = globalThis.setInterval(
      () => setNow(minutesOf(clock.format(new Date()))),
      MINUTE_MS,
    );
    return () => globalThis.clearInterval(timer);
  }, []);
  return now;
}

/** Today's lesson in progress, or the next one, chosen in school time. */
export function pickNowLesson(
  lessons: readonly Lesson[],
  { today, now }: { today: string; now: number },
): { lesson: Lesson; current: boolean } | null {
  const todays = lessons
    .filter((lesson) => lesson.date === today && lesson.state !== "CANCELLED")
    .toSorted((left, right) => left.startTime.localeCompare(right.startTime));
  const current = todays.find(
    (lesson) =>
      minutesOf(lesson.startTime) - OPENS_BEFORE_MINUTES <= now && now < minutesOf(lesson.endTime),
  );
  if (current) return { lesson: current, current: true };
  const next = todays.find((lesson) => minutesOf(lesson.startTime) > now);
  return next ? { lesson: next, current: false } : null;
}

/**
 * The teacher agenda opens with the lesson that matters now. It shares the agenda's week query,
 * so it adds no request when the current week is on screen.
 */
export function TeacherNowLesson(): ReactElement | null {
  const today = schoolToday();
  const from = monday(today);
  const query = trpc.classRecords.list.useQuery({ from, to: shiftDate(from, LAST_WEEKDAY) });
  const now = useSchoolMinutes();
  const picked = query.data ? pickNowLesson(query.data, { today, now }) : null;
  if (!picked) return null;
  return <NowLessonStrip lesson={picked.lesson} current={picked.current} />;
}

function NowLessonStrip({ lesson, current }: { lesson: Lesson; current: boolean }): ReactElement {
  const recorded = lesson.state === "RECORDED" || lesson.attendanceOnly;
  return (
    <section
      className={styles.strip}
      data-current={current}
      aria-label={current ? copyPt.lessonOfTheMoment : copyPt.nextLessonToday}
    >
      <span className={styles.when}>{current ? copyPt.now : `Hoje, ${lesson.startTime}`}</span>
      <div className={styles.lesson}>
        <span className={styles.name}>{lesson.className}</span>
        <span className={styles.time}>
          {lesson.startTime}–{lesson.endTime}
          {lesson.stageName ? ` · ${lesson.stageName}` : ""}
          {recorded ? " " + copyPt.bulletRegisteredAttendance : ""}
        </span>
      </div>
      <Button
        variant={current && !recorded ? "primary" : "secondary"}
        size="compact-responsive"
        nativeButton={false}
        render={<Link href={`/professor/agenda/${lesson.id}/chamada`} />}
      >
        {recorded ? copyPt.viewAttendance : copyPt.makeAttendance}
        <ArrowRight aria-hidden="true" />
      </Button>
    </section>
  );
}
