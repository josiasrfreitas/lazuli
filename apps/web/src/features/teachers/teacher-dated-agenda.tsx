"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement } from "react";
import { useRouter } from "next/navigation";
import {
  ScheduleCalendar,
  getScheduleCalendarRange,
  type CalendarEvent,
  type CalendarView,
} from "@lazuli/ui";
import { MeetingDialog, type Meeting } from "./meeting-dialog";
import { trpc } from "~/lib/trpc";
import { mondayOf, todayInSchool } from "./format";
import type { RouterOutputs } from "@lazuli/api";
import styles from "./teacher-overview.module.css";

const MINUTES_PER_HOUR = 60;
type Event = CalendarEvent & { href: string; meeting?: Meeting };
type Week = RouterOutputs["teachers"]["week"];
export function TeacherDatedAgenda({ id, back }: { id: string; back: string }): ReactElement {
  const [date, setDate] = useState(todayInSchool);
  const [view, setView] = useState<CalendarView>("week");
  const router = useRouter();
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const query = trpc.teachers.week.useQuery(
    { id, week: mondayOf(date) },
    { staleTime: 60_000, refetchOnWindowFocus: false },
  );
  const events = query.data ? agendaEvents(query.data, id) : [];
  const range = getScheduleCalendarRange({ date, view });
  const visible = events.filter((event) => event.date >= range.from && event.date <= range.through);
  const hours = occupiedHours(visible);
  return (
    <section className={styles.agenda} aria-label={copyPt.teachersSchedule}>
      <div>
        <h2>{copyPt.teachersSchedule}</h2>
        <p className="text-caption text-muted-foreground">
          {copyPt.lessonsAppointmentsAndTrialLessonsSaoPauloTime}
        </p>
        <p className="mt-1 text-caption text-muted-foreground">
          {copyPt.clickFutureLessonChooseReplacementDateOrRecordsBlocked}
        </p>
      </div>
      <ScheduleCalendar
        date={date}
        view={view}
        onDateChange={setDate}
        onViewChange={setView}
        events={events}
        hours={hours}
        scrollChaining
        emptyDisplay="message"
        density="compact"
        status={agendaStatus(query)}
        onRetry={() => void query.refetch()}
        onEventActivate={(event) =>
          event.meeting ? setMeeting(event.meeting) : router.push(event.href)
        }
        label={copyPt.teacherLessonsAndAppointments}
        emptyMessage={copyPt.noLessonsOrAttendanceDuringThisPeriod}
      />
      {meeting && <MeetingDialog meeting={meeting} back={back} onClose={() => setMeeting(null)} />}
    </section>
  );
}
function agendaEvents(data: Week, teacherId: string): Event[] {
  return [
    ...data.rows
      .filter((row) => !row.cancelled)
      .map((row) => ({
        id: `class:${row.classId}:${row.date}:${row.startTime}`,
        date: row.date,
        startTime: row.startTime,
        endTime: row.endTime,
        title: row.className,
        subtitle: row.substituteTeacherId
          ? formatMessage(copyPt.formatSubstitution, row.substituteTeacherName ?? copyPt.teacher)
          : (row.stageName ?? copyPt.lesson),
        tone:
          row.substituteTeacherId && row.substituteTeacherId !== teacherId
            ? ("warning" as const)
            : ("info" as const),
        meeting: row,
        disabled: !row.editable,
        ...(row.editable
          ? {
              description: row.substituteTeacherId
                ? copyPt.consultReplacement
                : copyPt.clickToRegisterAReplacementInThisLesson,
            }
          : {
              disabledReason: copyPt.lessonHasAlreadyStartedOrHasPossibleChangeTeacher,
            }),
        href: `/turmas/${row.classId}`,
      })),
    ...data.appointments
      .filter((row) => row.status !== "CANCELLED")
      .map((row) => ({
        id: `appointment:${row.id}`,
        date: row.date,
        startTime: row.startTime,
        endTime: row.endTime,
        title: row.studentName,
        subtitle: copyPt.service,
        tone: "accent" as const,
        href: `/alunos/${row.studentId}?secao=pedagogico`,
      })),
    ...data.introductions
      .filter((row) => row.status !== "CANCELLED")
      .map((row) => ({
        id: `introduction:${row.id}`,
        date: row.date,
        startTime: row.startTime,
        endTime: row.endTime,
        title: row.candidateName,
        subtitle: copyPt.trial,
        tone: "neutral" as const,
        href: `/interessados/${row.candidateId}`,
      })),
  ];
}

function occupiedHours(events: Event[]): { start: string; end: string } {
  if (events.length === 0) return { start: "08:00", end: "12:00" };
  const start = Math.floor(
    Math.min(...events.map((event) => clockMinutes(event.startTime))) / MINUTES_PER_HOUR,
  );
  const end = Math.ceil(
    Math.max(...events.map((event) => clockMinutes(event.endTime))) / MINUTES_PER_HOUR,
  );
  return {
    start: `${String(start).padStart(2, "0")}:00`,
    end: `${String(end).padStart(2, "0")}:00`,
  };
}

function clockMinutes(time: string): number {
  const [hour, minute] = time.split(":").map(Number);
  return hour! * MINUTES_PER_HOUR + minute!;
}

function agendaStatus({
  isError,
  isPending,
}: {
  isError: boolean;
  isPending: boolean;
}): "error" | "loading" | "ready" {
  if (isError) return "error";
  return isPending ? "loading" : "ready";
}
