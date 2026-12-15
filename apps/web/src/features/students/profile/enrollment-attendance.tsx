import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { CircleAlert } from "lucide-react";
import { cn, useArrival } from "@lazuli/ui";
import { formatAttendancePercent } from "~/lib/format";
import type { StudentEnrollment } from "./logic";
import styles from "./student-profile.module.css";
import { MetricHeading } from "./metric-heading";
import { AttendanceHistoryDialog } from "./attendance-history-dialog";

type Attendance = StudentEnrollment["attendance"];

export function EnrollmentAttendance({
  attendance,
  studentId,
  studentName,
  enrollmentId,
}: {
  attendance: Attendance;
  studentId: string;
  studentName: string;
  enrollmentId: string;
}): ReactElement {
  const arrival = useArrival(true);
  return (
    <section aria-label={copyPt.attendanceInTheSemester} className="flex min-w-0 flex-col gap-2">
      <AttendanceSummary attendance={attendance} arrival={arrival} />
      {attendance.percent !== null && (
        <meter
          className={cn(styles.attendanceMeter, arrival)}
          min={0}
          max={1}
          value={attendance.percent}
          data-flagged={attendance.flagged || undefined}
          aria-label={copyPt.attendanceInTheSemester}
          aria-valuetext={formatAttendancePercent(attendance.percent)}
        />
      )}
      {attendance.heldMinutes > 0 && <AttendanceDetail attendance={attendance} arrival={arrival} />}
      {attendance.flagged && (
        <p className="flex items-start gap-2 text-sm text-warning">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {copyPt.under75PercentFollowTheAbsences}
        </p>
      )}
      <div className={cn("mt-auto pt-1", arrival)}>
        <AttendanceHistoryDialog
          studentId={studentId}
          studentName={studentName}
          enrollmentId={enrollmentId}
        />
      </div>
    </section>
  );
}

type AttendanceReadingProps = { attendance: Attendance; arrival: string | undefined };

function AttendanceSummary({ attendance, arrival }: AttendanceReadingProps): ReactElement {
  return (
    <div className="grid gap-2">
      <MetricHeading label={copyPt.attendance}>
        {attendance.presentMinutes} {copyPt.attendanceMin} {attendance.compensatedMinutes}{" "}
        {copyPt.minOfMakeupLessonIn} {attendance.heldMinutes} {copyPt.lessonMinConfirmed}
      </MetricHeading>
      <p
        className={cn(
          "font-numeric text-4xl font-semibold leading-none tracking-tight tabular-nums",
          attendance.flagged ? "text-warning" : "text-heading",
          arrival,
        )}
      >
        {formatAttendancePercent(attendance.percent)}
      </p>
      <p className={cn("text-caption text-muted-foreground", arrival)}>
        {attendance.heldSessions
          ? formatMessage(
              copyPt.formatIn3,
              attendance.presentCount,
              attendance.presentCount === 1 ? copyPt.attendance4 : copyPt.attendanceRecords3,
              attendance.heldSessions,
              attendance.heldSessions === 1 ? "aula" : "aulas",
            )
          : copyPt.noConfirmedAttendanceRecords}
      </p>
    </div>
  );
}

function AttendanceDetail({ attendance, arrival }: AttendanceReadingProps): ReactElement {
  return (
    <div className={cn("grid gap-2", arrival)}>
      <dl className="flex flex-wrap gap-x-6 gap-y-2">
        <div className="flex items-baseline gap-1.5">
          <dt className="order-2 text-caption text-muted-foreground">{copyPt.minAbsent}</dt>
          <dd className="order-1 font-numeric text-lg font-semibold tabular-nums">
            {attendance.missingMinutes}
          </dd>
        </div>
        <div className="flex items-baseline gap-1.5">
          <dt className="order-2 text-caption text-muted-foreground">{copyPt.minRestored}</dt>
          <dd className="order-1 font-numeric text-lg font-semibold tabular-nums">
            {attendance.compensatedMinutes}
          </dd>
        </div>
      </dl>
    </div>
  );
}
