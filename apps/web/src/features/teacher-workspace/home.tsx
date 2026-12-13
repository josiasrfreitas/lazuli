"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { schoolToday } from "~/features/class-records/calendar-model";
import { trpc } from "~/lib/trpc";
import { greeting, homeLongDate } from "./home-parts";
import { HomeAttendance, HomeAttention, HomeKpis } from "./home-insights";
import { TeacherHomePending } from "./home-pending";
import { HomeToday } from "./home-today";
import { useTeacherHome } from "./home-state";
import { useTeacherMetrics } from "./dashboard/model";
import styles from "./home.module.css";

/**
 * The teacher's day at a glance: the lesson to call now, how the students are doing and
 * what is waiting. Phones read it top to bottom; desktops split insight from work.
 */
export function TeacherHome(): ReactElement {
  const { home, pending, firstName } = useTeacherHome();
  const metrics = useTeacherMetrics();
  const weekly = trpc.teacherWorkspace.weeklyAttendance.useQuery({ days: 30 });
  const today = home.data?.today ?? schoolToday();
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1>{firstName ? `${greeting()}, ${firstName}.` : copyPt.yourDay}</h1>
        <p>
          <time dateTime={today}>{homeLongDate(today)}</time>
        </p>
      </header>
      <HomeToday date={today} />
      <HomeKpis home={home} pending={pending} metrics={metrics} weekly={weekly} />
      <div className={styles.columns}>
        <div className={styles.column}>
          <HomeAttention metrics={metrics} />
          <TeacherHomePending home={home} pending={pending} />
        </div>
        <div className={styles.column}>
          <HomeAttendance weekly={weekly} metrics={metrics} />
        </div>
      </div>
    </div>
  );
}
