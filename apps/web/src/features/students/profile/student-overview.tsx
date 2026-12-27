"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { formatClassScheduleType } from "@lazuli/domain";
import type { ReactElement, ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, CalendarDays, GraduationCap } from "lucide-react";
import { Badge, Button, InlineSkeleton, cn, useArrival } from "@lazuli/ui";
import { formatDateOnlyBR } from "~/lib/format";
import { useStudentPedagogy, type StudentEnrollment, type StudentProfile } from "./logic";
import { StudentPendingActions } from "./student-pending-actions";
import { StudentNotes } from "./student-notes";
import { StudentHealth } from "./student-health";
import { ProfileError } from "./profile-shared";
import styles from "./student-overview.module.css";
import { ContinuityCard } from "~/features/continuity/continuity-card";
import { useStaffAccess } from "~/lib/staff-access-context";
import { useTeacherRecordAccess } from "~/features/teachers/teacher-record-access";

type Navigate = (section: "cadastro" | "pedagogico" | "financeiro") => void;
const DAYS: Record<string, string> = {
  MONDAY: copyPt.mon,
  TUESDAY: copyPt.tue,
  WEDNESDAY: copyPt.wed,
  THURSDAY: copyPt.thu,
  FRIDAY: copyPt.fri,
  SATURDAY: copyPt.sat,
  SUNDAY: copyPt.sun,
};
const WEEKDAYS = Object.keys(DAYS);

/** One tree for both states: cards, titles and labels stay mounted while their values arrive. */
export function StudentOverview({
  studentId,
  profile,
  navigate,
  pedagogy,
}: {
  studentId: string;
  profile: StudentProfile | undefined;
  navigate: Navigate;
  pedagogy: ReturnType<typeof useStudentPedagogy>;
}): ReactElement {
  return (
    <div className={styles.overview}>
      <div className={styles.summaryGrid}>
        <OverviewMain studentId={studentId} navigate={navigate} pedagogy={pedagogy} />
        <div className={styles.healthColumn}>
          <StudentHealth studentId={studentId} />
        </div>
      </div>
      <div className={styles.workGrid}>
        <StudentNotes profile={profile} />
        <StudentPendingActions studentId={studentId} pedagogy={pedagogy} onNavigate={navigate} />
      </div>
    </div>
  );
}

function OverviewMain({
  studentId,
  navigate,
  pedagogy,
}: {
  studentId: string;
  navigate: Navigate;
  pedagogy: ReturnType<typeof useStudentPedagogy>;
}): ReactElement {
  return (
    <div className={styles.mainColumn}>
      <section className={styles.enrollment} aria-labelledby="overview-enrollment-title">
        <header className={styles.sectionHeading}>
          <h2 id="overview-enrollment-title">{copyPt.currentEnrollment}</h2>
          <Button variant="link" size="sm" onClick={() => navigate("pedagogico")}>
            {copyPt.academics} <ArrowRight aria-hidden="true" />
          </Button>
        </header>
        <EnrollmentState pedagogy={pedagogy} studentId={studentId} />
      </section>
    </div>
  );
}

function EnrollmentState({
  pedagogy,
  studentId,
}: {
  pedagogy: ReturnType<typeof useStudentPedagogy>;
  studentId: string;
}): ReactElement {
  const arrival = useArrival(Boolean(pedagogy.data));
  if (pedagogy.isError) {
    return (
      <ProfileError message={copyPt.couldNotLoadPlate} onRetry={() => void pedagogy.refetch()} />
    );
  }
  if (pedagogy.data) {
    return (
      <EnrollmentSummary
        rows={pedagogy.data.enrollments}
        today={pedagogy.data.today}
        studentId={studentId}
        arrival={arrival}
      />
    );
  }
  return <EnrollmentSummaryLoading />;
}

function EnrollmentSummary({
  rows,
  today,
  studentId,
  arrival,
}: {
  rows: StudentEnrollment[];
  today: string;
  studentId: string;
  arrival: string | undefined;
}): ReactElement {
  const current = rows.filter((row) => row.current);
  if (current.length === 0) {
    const next = rows
      .filter((row) => row.entryDate > today)
      .toSorted((first, second) => first.entryDate.localeCompare(second.entryDate))[0];
    return (
      <div className={cn(styles.enrollmentEmpty, arrival)}>
        <GraduationCap aria-hidden="true" />
        <h3>{enrollmentEmptyTitle(Boolean(next), rows.length)}</h3>
        <p>
          {next
            ? formatMessage(
                copyPt.formatStartsOn,
                next.class.name,
                formatDateOnlyBR(next.entryDate),
              )
            : enrollmentEmptyDetail(rows.length)}
        </p>
      </div>
    );
  }
  return (
    <>
      {current.map((row) => (
        <CurrentSummary
          key={row.id}
          row={row}
          today={today}
          studentId={studentId}
          arrival={arrival}
        />
      ))}
    </>
  );
}

function enrollmentEmptyTitle(hasNext: boolean, count: number): string {
  if (hasNext) return copyPt.theNextStepIsAlreadyDated;
  return count === 0 ? copyPt.firstClassComesNext : copyPt.noEnrollmentInProgress;
}

function enrollmentEmptyDetail(count: number): string {
  return count === 0
    ? copyPt.setClassPendingItemsPrepareStudentsEntrance
    : copyPt.seeTheHistoryAndContinuityInTheAcademic;
}

function CurrentSummary({
  row,
  today,
  studentId,
  arrival,
}: {
  row: StudentEnrollment;
  today: string;
  studentId: string;
  arrival: string | undefined;
}): ReactElement {
  const stage = row.progress.find(
    (item) => item.startDate <= today && (!item.endDate || item.endDate >= today),
  );
  const back = encodeURIComponent(`/alunos/${studentId}`);
  const { administrative } = useStaffAccess();
  return (
    <EnrollmentFrame
      arrival={arrival}
      title={
        <Link href={`/turmas/${row.class.id}?voltar=${back}`} title={copyPt.openClass}>
          {stage?.stage ?? copyPt.stageTbd}
          <ArrowUpRight aria-hidden="true" />
        </Link>
      }
      badge={<Badge variant="neutral">{formatClassScheduleType(row.class.scheduleType)}</Badge>}
      period={
        <>
          {row.class.semester} ·{" "}
          {row.class.format === "IN_PERSON" ? copyPt.inPerson : copyPt.online} {copyPt.bulletSince}{" "}
          {formatDateOnlyBR(row.entryDate)}
          {row.exitDate && formatMessage(copyPt.formatLeftOn, formatDateOnlyBR(row.exitDate))}
        </>
      }
      teacher={
        row.class.teacher ? <TeacherName teacher={row.class.teacher} back={back} /> : copyPt.tbd
      }
      lessons={<EnrollmentLessons schedule={row.class.schedule} />}
      next={administrative && <ContinuityCard studentId={studentId} enrollmentId={row.id} />}
    />
  );
}

function EnrollmentLessons({
  schedule,
}: {
  schedule: StudentEnrollment["class"]["schedule"];
}): ReactElement {
  if (schedule.length === 0) return <>{copyPt.seeTheMeetingsInTheSchedule}</>;
  return (
    <ul>
      {schedule
        .toSorted(
          (first, second) =>
            WEEKDAYS.indexOf(first.weekday) - WEEKDAYS.indexOf(second.weekday) ||
            first.startTime.localeCompare(second.startTime),
        )
        .map((slot) => (
          <li key={slot.id}>
            {DAYS[slot.weekday]}{" "}
            <span>
              {slot.startTime}–{slot.endTime}
            </span>
          </li>
        ))}
    </ul>
  );
}

/** The enrollment layout shared by the reading and its placeholder. */
function EnrollmentFrame({
  title,
  badge,
  period,
  teacher,
  lessons,
  arrival,
  next,
}: Record<"title" | "badge" | "period" | "teacher" | "lessons", ReactNode> & {
  arrival?: string | undefined;
  /** What comes after this class. */
  next?: ReactNode;
}): ReactElement {
  return (
    <article className={styles.enrollmentSummary}>
      <div className={cn(styles.stageHeading, arrival)}>
        <h3>{title}</h3>
        {badge}
      </div>
      <p className={cn(styles.enrollmentPeriod, arrival)}>{period}</p>
      <dl className={styles.enrollmentFacts}>
        <div>
          <dt>
            <GraduationCap aria-hidden="true" /> {copyPt.teacher}
          </dt>
          <dd className={arrival}>{teacher}</dd>
        </div>
        <div>
          <dt>
            <CalendarDays aria-hidden="true" /> {copyPt.lessons}
          </dt>
          <dd className={arrival}>{lessons}</dd>
        </div>
      </dl>
      {next}
    </article>
  );
}

function EnrollmentSummaryLoading(): ReactElement {
  return (
    <div aria-busy="true" aria-label={copyPt.loadingEnrollment}>
      <EnrollmentFrame
        title={<InlineSkeleton shape="block" className="h-6 w-48 max-w-full" />}
        badge={<InlineSkeleton shape="block" className="h-5.25 w-16" />}
        period={<InlineSkeleton className="w-72 max-w-full" />}
        teacher={<InlineSkeleton className="w-32 max-w-full" />}
        lessons={<InlineSkeleton className="w-36 max-w-full" />}
      />
    </div>
  );
}

/** The teacher's name, linked to their record for a profile that may open it. */
function TeacherName({
  teacher,
  back,
}: {
  teacher: { id: string; name: string };
  back: string;
}): ReactElement {
  if (!useTeacherRecordAccess()) return <>{teacher.name}</>;
  return <Link href={`/professores/${teacher.id}?voltar=${back}`}>{teacher.name}</Link>;
}
