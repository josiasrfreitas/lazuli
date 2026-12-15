"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { formatClassScheduleType } from "@lazuli/domain";
import { useState, type ReactElement } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, ChevronDown, GraduationCap } from "lucide-react";
import { Button, cn, useArrival } from "@lazuli/ui";
import { formatDateOnlyBR } from "~/lib/format";
import type { StudentEnrollment, StudentProfile } from "./logic";
import { EnrollmentAttendance } from "./enrollment-attendance";
import { EnrollmentGradeAverage } from "./enrollment-grade-average";

import styles from "./student-profile.module.css";
import { useTeacherRecordAccess } from "~/features/teachers/teacher-record-access";

type EnrollmentProps = { enrollment: StudentEnrollment; today: string };

export function CurrentEnrollment({
  enrollment,
  today,
  profile,
}: EnrollmentProps & { profile: StudentProfile }): ReactElement {
  const stage = enrollment.progress.find(
    (item) => item.startDate <= today && (!item.endDate || item.endDate >= today),
  );
  return (
    <article
      aria-label={copyPt.effectiveEnrollment}
      className="min-w-0 rounded-lg border border-transparent bg-card"
    >
      <div className="grid gap-5 px-5 py-4 lg:grid-cols-2 lg:gap-8">
        <div className="grid content-start gap-3">
          <EnrollmentHeading enrollment={enrollment} today={today} />
          <EnrollmentSchedule enrollment={enrollment} studentId={profile.id} />
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-border/60 pt-2">
            <Button
              variant="link"
              size="inline"
              nativeButton={false}
              render={<Link href={planningHref({ enrollment, today, studentId: profile.id })} />}
            >
              {copyPt.viewTeachingPlan} <ArrowUpRight aria-hidden="true" />
            </Button>
            {enrollment.progress.length > 1 && (
              <ProgressJourney enrollment={enrollment} today={today} studentId={profile.id} />
            )}
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 border-t sm:grid-cols-2 border-border/60 pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
          <EnrollmentAttendance
            attendance={enrollment.attendance}
            studentId={profile.id}
            studentName={profile.contact.fullName}
            enrollmentId={enrollment.id}
          />
          <EnrollmentGradeAverage
            progressId={stage?.id}
            studentId={profile.id}
            studentName={profile.contact.fullName}
          />
        </div>
      </div>
    </article>
  );
}

function EnrollmentHeading({ enrollment, today }: EnrollmentProps): ReactElement {
  const stage = enrollment.progress.find(
    (item) => item.startDate <= today && (!item.endDate || item.endDate >= today),
  );
  const arrival = useArrival(true);
  return (
    <div className={cn("grid gap-1", arrival)}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="font-display text-(length:--lz-text-page-title) leading-9 font-medium tracking-tight text-heading">
          {stage?.stage ?? copyPt.uninformedStage}
        </h2>
        <p className="text-base text-muted-foreground">{stage?.track ?? copyPt.uninformedTrail}</p>
      </div>
      <p className="text-caption text-muted-foreground">
        {copyPt.enrollment} {enrollment.class.semester} ·{" "}
        {formatClassScheduleType(enrollment.class.scheduleType)} ·{" "}
        {enrollment.class.format === "IN_PERSON" ? copyPt.inPerson : copyPt.online}{" "}
        {copyPt.bulletSince} {formatDateOnlyBR(enrollment.entryDate)}
        {enrollment.exitDate &&
          formatMessage(copyPt.formatLeftOn, formatDateOnlyBR(enrollment.exitDate))}
      </p>
    </div>
  );
}

const WEEKDAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
const DAYS: Record<string, string> = {
  MONDAY: copyPt.mon,
  TUESDAY: copyPt.tue,
  WEDNESDAY: copyPt.wed,
  THURSDAY: copyPt.thu,
  FRIDAY: copyPt.fri,
  SATURDAY: copyPt.sat,
  SUNDAY: copyPt.sun,
};
function EnrollmentSchedule({
  enrollment,
  studentId,
}: {
  enrollment: StudentEnrollment;
  studentId: string;
}): ReactElement {
  const back = encodeURIComponent(`/alunos/${studentId}`);
  const teacherRecord = useTeacherRecordAccess();
  const arrival = useArrival(true);
  return (
    <div className="grid gap-2">
      <div className={cn("flex flex-wrap items-center gap-x-6 gap-y-1", arrival)}>
        <Link
          className="inline-flex min-h-11 items-center gap-2 text-base font-semibold text-interactive hover:underline sm:min-h-0 sm:text-sm"
          href={`/turmas/${enrollment.class.id}?voltar=${back}`}
        >
          {copyPt.viewClass} <ArrowUpRight aria-hidden="true" className="size-3.5" />
        </Link>
        {enrollment.class.teacher &&
          (teacherRecord ? (
            <Link
              className="inline-flex min-h-11 items-center gap-2 text-base text-muted-foreground hover:text-foreground sm:min-h-0 sm:text-sm"
              href={`/professores/${enrollment.class.teacher.id}?voltar=${back}`}
            >
              <GraduationCap aria-hidden="true" className="size-4 shrink-0 text-icon" />
              {enrollment.class.teacher.name}
            </Link>
          ) : (
            <span className="inline-flex min-h-11 items-center gap-2 text-base text-muted-foreground sm:min-h-0 sm:text-sm">
              <GraduationCap aria-hidden="true" className="size-4 shrink-0 text-icon" />
              {enrollment.class.teacher.name}
            </span>
          ))}
      </div>
      <div className="flex items-start gap-2 text-base sm:text-sm">
        <CalendarDays aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-icon" />
        <ul className={cn("flex flex-wrap gap-x-4 gap-y-1", arrival)}>
          {enrollment.class.schedule
            .toSorted(
              (left, right) =>
                WEEKDAYS.indexOf(left.weekday) - WEEKDAYS.indexOf(right.weekday) ||
                left.startTime.localeCompare(right.startTime),
            )
            .map((slot) => (
              <li key={slot.id} className="inline-flex items-baseline gap-2">
                <span>{DAYS[slot.weekday]}</span>
                <span className="font-numeric tabular-nums text-muted-foreground">
                  {slot.startTime}–{slot.endTime}
                </span>
              </li>
            ))}
        </ul>
      </div>
    </div>
  );
}

function ProgressJourney({
  enrollment,
  today,
  studentId,
}: EnrollmentProps & { studentId: string }): ReactElement {
  const [pointerNavigation, setPointerNavigation] = useState(false);
  return (
    <details
      className={`group open:basis-full ${styles.journey}`}
      data-pointer-navigation={pointerNavigation || undefined}
    >
      <summary
        onClick={(event) => setPointerNavigation(event.detail > 0)}
        onKeyDown={() => setPointerNavigation(false)}
        className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-2 text-caption text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring sm:min-h-0"
      >
        <ChevronDown
          aria-hidden="true"
          className="size-3.5 transition-transform group-open:rotate-180 motion-reduce:transition-none"
        />
        <span className="font-medium text-foreground">{copyPt.course2}</span>
        <span>
          · {enrollment.progress.length}{" "}
          {enrollment.progress.length === 1 ? copyPt.stageRegistered : copyPt.registeredStages}
        </span>
      </summary>
      <ol className="mt-3 grid gap-3 sm:grid-cols-2">
        {enrollment.progress.toReversed().map((item) => (
          <ProgressJourneyItem
            key={item.id}
            item={item}
            today={today}
            studentId={studentId}
            personalized={enrollment.class.scheduleType === "PERSONALIZED"}
          />
        ))}
      </ol>
      {enrollment.progress.length === 0 && (
        <p className="px-5 pb-4 text-sm text-muted-foreground">
          {copyPt.noStagesRegisteredOnThisPlate}
        </p>
      )}
    </details>
  );
}

function ProgressJourneyItem({
  item,
  today,
  studentId,
  personalized,
}: {
  item: StudentEnrollment["progress"][number];
  today: string;
  studentId: string;
  personalized: boolean;
}): ReactElement {
  return (
    <li className="grid gap-1 border-l border-border-strong pl-3">
      <span className="text-sm font-medium">{item.stage}</span>
      <span className="text-caption text-muted-foreground">
        {formatDateOnlyBR(item.startDate)}
        {progressEndLabel(item, today)}
      </span>
      {personalized && (
        <Link
          className="inline-flex min-h-11 items-center text-caption text-interactive hover:underline sm:min-h-0"
          href={`/alunos/${studentId}?secao=planejamento&percurso=${item.id}`}
          aria-label={formatMessage(copyPt.formatViewTeachingPlanFor, item.stage)}
        >
          {copyPt.viewTeachingPlan}
        </Link>
      )}
    </li>
  );
}

function progressEndLabel(item: StudentEnrollment["progress"][number], today: string): string {
  if (item.endDate) return ` — ${formatDateOnlyBR(item.endDate)}`;
  return item.startDate > today ? " " + copyPt.bulletScheduled : " " + copyPt.bulletInProgress;
}
function planningHref({
  enrollment,
  today,
  studentId,
}: {
  enrollment: StudentEnrollment;
  today: string;
  studentId: string;
}): string {
  if (enrollment.class.scheduleType !== "PERSONALIZED")
    return `/turmas/${enrollment.class.id}?secao=planejamento&voltar=${encodeURIComponent(`/alunos/${studentId}`)}`;
  const progress = enrollment.progress.find(
    (item) => item.startDate <= today && (!item.endDate || item.endDate >= today),
  );
  return `/alunos/${studentId}?secao=planejamento${progress ? `&percurso=${progress.id}` : ""}`;
}
