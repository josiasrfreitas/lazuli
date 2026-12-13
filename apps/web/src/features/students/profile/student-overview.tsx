"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { formatClassScheduleType } from "@lazuli/domain";
import type { ReactElement } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  GraduationCap,
  NotebookPen,
  Pencil,
  CircleCheck,
} from "lucide-react";
import { Badge, Button, InlineSkeleton } from "@lazuli/ui";
import { formatDateOnlyBR } from "~/lib/format";
import { useStudentPedagogy, type StudentEnrollment, type StudentProfile } from "./logic";
import { StudentPendingActions } from "./student-pending-actions";
import { StudentNotes } from "./student-notes";
import { StudentHealth, StudentHealthLoading } from "./student-health";
import { ProfileError } from "./profile-shared";
import styles from "./student-overview.module.css";
import loading from "./student-loading.module.css";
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

export function StudentOverview({
  profile,
  navigate,
  pedagogy,
}: {
  profile: StudentProfile;
  navigate: Navigate;
  pedagogy: ReturnType<typeof useStudentPedagogy>;
}): ReactElement {
  return (
    <div className={styles.overview}>
      <div className={styles.summaryGrid}>
        <OverviewMain profile={profile} navigate={navigate} pedagogy={pedagogy} />
        <div className={styles.healthColumn}>
          <StudentHealth studentId={profile.id} />
        </div>
      </div>
      <div className={styles.workGrid}>
        <StudentNotes profile={profile} />
        <StudentPendingActions studentId={profile.id} pedagogy={pedagogy} onNavigate={navigate} />
      </div>
    </div>
  );
}

function OverviewMain({
  profile,
  navigate,
  pedagogy,
}: {
  profile: StudentProfile;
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
        <EnrollmentState pedagogy={pedagogy} studentId={profile.id} />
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
      />
    );
  }
  return <EnrollmentSummaryLoading />;
}

function EnrollmentSummary({
  rows,
  today,
  studentId,
}: {
  rows: StudentEnrollment[];
  today: string;
  studentId: string;
}): ReactElement {
  const current = rows.filter((row) => row.current);
  if (current.length === 0) {
    const next = rows
      .filter((row) => row.entryDate > today)
      .toSorted((first, second) => first.entryDate.localeCompare(second.entryDate))[0];
    return (
      <div className={styles.enrollmentEmpty}>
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
        <CurrentSummary key={row.id} row={row} today={today} studentId={studentId} />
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
}: {
  row: StudentEnrollment;
  today: string;
  studentId: string;
}): ReactElement {
  const stage = row.progress.find(
    (item) => item.startDate <= today && (!item.endDate || item.endDate >= today),
  );
  const back = encodeURIComponent(`/alunos/${studentId}`);
  return (
    <article className={styles.enrollmentSummary}>
      <div className={styles.stageHeading}>
        <h3>
          <Link
            href={`/turmas/${row.class.id}?voltar=${back}`}
            title={formatMessage(copyPt.formatOpenClass3, row.class.name)}
          >
            {stage?.stage ?? row.class.name}
            <ArrowUpRight aria-hidden="true" />
          </Link>
        </h3>
        <Badge variant="neutral">{formatClassScheduleType(row.class.scheduleType)}</Badge>
      </div>
      <p className={styles.enrollmentPeriod}>
        {row.class.semester} · {row.class.format === "IN_PERSON" ? copyPt.inPerson : copyPt.online}{" "}
        {copyPt.bulletSince} {formatDateOnlyBR(row.entryDate)}
        {row.exitDate && formatMessage(copyPt.formatLeftOn, formatDateOnlyBR(row.exitDate))}
      </p>
      <EnrollmentFacts row={row} back={back} />
    </article>
  );
}

function EnrollmentFacts({ row, back }: { row: StudentEnrollment; back: string }): ReactElement {
  return (
    <dl className={styles.enrollmentFacts}>
      <div>
        <dt>
          <GraduationCap aria-hidden="true" /> {copyPt.teacher}
        </dt>
        <dd>
          {row.class.teacher ? <TeacherName teacher={row.class.teacher} back={back} /> : copyPt.tbd}
        </dd>
      </div>
      <div>
        <dt>
          <CalendarDays aria-hidden="true" /> {copyPt.lessons}
        </dt>
        <dd>
          {row.class.schedule.length > 0 ? (
            <ul>
              {row.class.schedule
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
          ) : (
            copyPt.seeTheMeetingsInTheSchedule
          )}
        </dd>
      </div>
    </dl>
  );
}

function EnrollmentSummaryLoading(): ReactElement {
  return (
    <div
      className={`${styles.enrollmentSummary} ${loading.surface}`}
      aria-busy="true"
      aria-label={copyPt.loadingEnrollment}
    >
      <div className={styles.stageHeading}>
        <InlineSkeleton shape="block" className="h-7 w-48 max-w-full" />
        <InlineSkeleton shape="block" className="h-5 w-16" />
      </div>
      <p className={styles.enrollmentPeriod}>
        <InlineSkeleton className="w-72 max-w-full" />
      </p>
      <dl className={styles.enrollmentFacts}>
        <div>
          <dt>
            <GraduationCap aria-hidden="true" /> {copyPt.teacher}
          </dt>
          <dd>
            <InlineSkeleton className="h-3 w-32 max-w-full" />
          </dd>
        </div>
        <div>
          <dt>
            <CalendarDays aria-hidden="true" /> {copyPt.lessons}
          </dt>
          <dd>
            <InlineSkeleton className="h-3 w-36 max-w-full" />
          </dd>
        </div>
      </dl>
    </div>
  );
}

export function StudentOverviewLoading(): ReactElement {
  return (
    <div className={styles.overview} aria-busy="true" aria-label={copyPt.loadingStudentOverview}>
      <div className={styles.summaryGrid}>
        <section className={styles.enrollment}>
          <header className={styles.sectionHeading}>
            <h2>{copyPt.currentEnrollment}</h2>
          </header>
          <EnrollmentSummaryLoading />
        </section>
        <div className={styles.healthColumn}>
          <StudentHealthLoading />
        </div>
      </div>
      <div className={styles.workGrid}>
        <section className={styles.notes}>
          <header className={styles.sectionHeading}>
            <h2>
              <NotebookPen aria-hidden="true" /> {copyPt.notes}
            </h2>
            <Button size="sm" variant="ghost" disabled>
              <Pencil aria-hidden="true" /> {copyPt.edit}
            </Button>
          </header>
          <InlineSkeleton className="mt-6 w-5/6" />
        </section>
        <section className={styles.notes}>
          <header className={styles.sectionHeading}>
            <h2>
              <CircleCheck aria-hidden="true" /> {copyPt.pendingItems}
            </h2>
          </header>
          <InlineSkeleton className="mt-6 w-5/6" />
        </section>
      </div>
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
