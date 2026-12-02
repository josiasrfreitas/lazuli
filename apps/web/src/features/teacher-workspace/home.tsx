"use client";
import type { ReactElement } from "react";
import { schoolToday } from "~/features/class-records/calendar-model";
import { AgendaLink, homeLongDate } from "./home-parts";
import { HomeAttendance } from "./home-attendance";
import { TeacherHomePending } from "./home-pending";
import { useTeacherHome } from "./home-state";
import styles from "./home.module.css";

export function TeacherHome(): ReactElement {
  const { home, pending, firstName } = useTeacherHome();
  return (
    <div className={styles.page}>
      <div className={styles.inner}>
        <HomeWelcome name={firstName} today={home.data?.today ?? schoolToday()} />
        <div className={styles.columns}>
          <TeacherHomePending home={home} pending={pending} />
          <HomeAttendance />
        </div>
      </div>
    </div>
  );
}
function HomeWelcome({ name, today }: { name: string | undefined; today: string }): ReactElement {
  return (
    <header className={styles.header}>
      <div>
        <h1>{name ? `Olá, ${name}.` : "Seu início"}</h1>
        <p>
          <time dateTime={today}>{homeLongDate(today)}</time>
        </p>
      </div>
      <AgendaLink />
    </header>
  );
}
