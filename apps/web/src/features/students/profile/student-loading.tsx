import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { useQueryState } from "nuqs";
import { ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays, Info } from "lucide-react";
import agenda from "~/features/appointments/student-carousel.module.css";
import { Button, InlineSkeleton } from "@lazuli/ui";
import {
  DeskHeading,
  StudentDeskLoading,
} from "~/features/pedagogical-follow-up/student-desk-loading";
import { useStaffAccess } from "~/lib/staff-access-context";
import desk from "~/features/pedagogical-follow-up/student-desk.module.css";
import styles from "./student-loading.module.css";

/** Mirrors `CurrentEnrollment`: same frame, columns and line boxes, with the known labels in place. */
export function EnrollmentLoading(): ReactElement {
  return (
    <article
      aria-label={copyPt.loadingEnrollment}
      aria-busy="true"
      className="min-w-0 rounded-lg border border-transparent bg-card"
    >
      <div className="grid gap-5 px-5 py-4 lg:grid-cols-2 lg:gap-8">
        <div className="grid content-start gap-3">
          <div className="grid gap-1">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <p className="font-display text-(length:--lz-text-page-title) leading-9 font-medium">
                <InlineSkeleton shape="block" className="h-6 w-40" />
              </p>
              <p className="text-base">
                <InlineSkeleton className="w-16" />
              </p>
            </div>
            <p className="text-caption">
              <InlineSkeleton className="w-72 max-w-full" />
            </p>
          </div>
          <div className="grid gap-2">
            <div className="flex min-h-11 flex-wrap items-center gap-x-6 gap-y-1 text-base sm:min-h-0 sm:text-sm">
              <span>
                <InlineSkeleton className="w-20" />
              </span>
              <span>
                <InlineSkeleton className="w-32" />
              </span>
            </div>
            <div className="flex items-start gap-2 text-base sm:text-sm">
              <CalendarDays aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-icon" />
              <span>
                <InlineSkeleton className="w-48" />
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-border/60 pt-2">
            <Button variant="link" size="inline" disabled>
              {copyPt.viewTeachingPlan} <ArrowUpRight aria-hidden="true" />
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 border-t sm:grid-cols-2 border-border/60 pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
          <section className="flex min-w-0 flex-col gap-2">
            <MetricLabel label={copyPt.attendance} />
            <MetricReadingLoading />
            <InlineSkeleton className="block h-1.5 w-full" />
            <p className="text-lg">
              <InlineSkeleton className="w-40 max-w-full" />
            </p>
            <div className="mt-auto pt-1">
              <span className="flex min-h-control-sm items-center">
                <InlineSkeleton className="w-36" />
              </span>
            </div>
          </section>
          <section className="flex min-w-0 flex-col gap-2 border-l border-border/60 pl-4 sm:pl-5">
            <MetricLabel label={copyPt.overallAverage} />
            <MetricReadingLoading lines={2} />
            <div className="mt-auto pt-1">
              <span className="flex min-h-control-sm items-center">
                <InlineSkeleton className="w-36" />
              </span>
            </div>
          </section>
        </div>
      </div>
    </article>
  );
}

function MetricLabel({ label }: { label: string }): ReactElement {
  return (
    <div className="flex min-h-control-sm items-center justify-between gap-2">
      <h3 className="text-sm font-medium text-muted-foreground">{label}</h3>
      <Button variant="text" size="icon-sm" disabled aria-hidden="true" tabIndex={-1}>
        <Info className="size-3.5" />
      </Button>
    </div>
  );
}

/** The large figure and its captions, in the line boxes the reading uses. */
export function MetricReadingLoading({ lines = 1 }: { lines?: number }): ReactElement {
  return (
    <div className="grid gap-2" aria-hidden="true">
      <p className="font-numeric text-4xl leading-none">
        <InlineSkeleton shape="block" className="h-7 w-20" />
      </p>
      {Array.from({ length: lines }, (_value, line) => (
        <p key={line} className="text-caption">
          <InlineSkeleton className={line === 0 ? "w-36 max-w-full" : "w-24 max-w-full"} />
        </p>
      ))}
    </div>
  );
}

/** Mirrors the first render of `StudentFollowUp`, so its own loading takes over unnoticed. */
export function FollowUpLoading(): ReactElement {
  const { administrative } = useStaffAccess();
  return (
    <section className={desk.workspace} aria-busy="true" aria-label={copyPt.loadingAccompaniment}>
      <DeskHeading admin={administrative} canRecord />
      <StudentDeskLoading />
    </section>
  );
}

export function PedagogyLoading(): ReactElement {
  const [requested] = useQueryState("definirTurma");
  if (requested === "1") return <FirstClassLoading />;
  return (
    <div className="grid min-w-0 gap-6">
      <EnrollmentLoading />
      <FollowUpLoading />
    </div>
  );
}

export function AppointmentsLoading({
  canSchedule = false,
}: {
  canSchedule?: boolean;
}): ReactElement {
  return (
    <section className={agenda.agenda} aria-label={copyPt.loadingAppointments} aria-busy="true">
      <header className={agenda.heading}>
        <h2>
          <CalendarDays aria-hidden="true" />
          {copyPt.services} <InlineSkeleton className="h-3 w-4" />
        </h2>
        <div className={agenda.actions}>
          <Button size="sm" variant="link" disabled>
            {copyPt.viewSchedule}
          </Button>
          {canSchedule && (
            <Button size="sm" variant="secondary" disabled>
              <CalendarDays aria-hidden="true" /> {copyPt.bookAppointment}
            </Button>
          )}
          <Button size="icon-sm" variant="ghost" disabled aria-label={copyPt.previousCalls}>
            <ArrowLeft />
          </Button>
          <Button size="icon-sm" variant="ghost" disabled aria-label={copyPt.upcomingAppointments}>
            <ArrowRight />
          </Button>
        </div>
      </header>
      <AppointmentsRailLoading />
    </section>
  );
}

function AppointmentsRailLoading(): ReactElement {
  return (
    <ul className={`${agenda.rail} ${styles.loadingRail}`} aria-hidden="true">
      {Array.from({ length: 16 }, (_value, item) => (
        <li key={item}>
          <div className={agenda.cell}>
            <div className={agenda.date}>
              <strong>
                <InlineSkeleton className="h-8 w-8 rounded-sm" />
              </strong>
              <span>
                <InlineSkeleton className="h-3 w-16" />
              </span>
            </div>
            <div className={agenda.body}>
              <strong>
                <InlineSkeleton className="h-3.5 w-28 max-w-full rounded-sm" />
              </strong>
              <span className={agenda.reason}>
                {[0, 1].map((line) => (
                  <span key={line} className="flex h-5 items-center">
                    <InlineSkeleton
                      className={
                        line === 1
                          ? "h-3 w-24 max-w-full rounded-sm"
                          : "h-3 w-40 max-w-full rounded-sm"
                      }
                    />
                  </span>
                ))}
              </span>
              <div className={agenda.meta}>
                <InlineSkeleton className="h-3 w-16" />
                <InlineSkeleton className="h-5 w-16" />
              </div>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function FirstClassLoading(): ReactElement {
  return (
    <div
      className="flex min-h-full min-w-0 flex-col"
      role="status"
      aria-busy="true"
      aria-label={copyPt.loadingAcademicData}
    >
      <span className="sr-only">{copyPt.loadingStudentsAcademicData}</span>
      <div
        className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16"
        aria-hidden="true"
      >
        <InlineSkeleton className="mb-2 size-12" />
        <InlineSkeleton className="h-7 w-80 max-w-full" />
        <InlineSkeleton className="h-4 w-96 max-w-full" />
        <InlineSkeleton className="h-4 w-72 max-w-full" />
        <InlineSkeleton className="h-10 w-48" />
      </div>
      <div className="flex items-center justify-center gap-3 py-6" aria-hidden="true">
        <InlineSkeleton className="size-5" />
        <InlineSkeleton className="h-4 w-56 max-w-full" />
      </div>
    </div>
  );
}
