import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { useQueryState } from "nuqs";
import { ArrowLeft, ArrowRight, CalendarDays } from "lucide-react";
import agenda from "~/features/appointments/student-carousel.module.css";
import { Button, InlineSkeleton } from "@lazuli/ui";
import { PedagogyPanelLoading } from "./pedagogy/pedagogy-loading";
import styles from "./student-loading.module.css";

export function PedagogyLoading(): ReactElement {
  const [requested] = useQueryState("definirTurma");
  if (requested === "1") return <FirstClassLoading />;
  return <PedagogyPanelLoading />;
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
