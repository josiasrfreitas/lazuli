"use client";
import type { ReactElement } from "react";
import { prefersReducedMotion } from "~/features/catalog-blocks/use-motion";
import { TeacherMetrics } from "../teacher-metrics";
import type { AttentionTarget } from "./attention";
import { AttentionList } from "./attention-list";
import { NextLessons } from "./next-lessons";
import { useTeacherMetrics, useTeacherNextLessons } from "./queries";
import styles from "./page.module.css";

export type OverviewTarget = Exclude<AttentionTarget, "incidents"> | "week";

/** What needs someone now, what comes next and, below, one card per question. */
export function TeacherOverview({
  id,
  name,
  back,
  onGo,
}: {
  id: string;
  name: string | null;
  back: string;
  onGo: (target: OverviewTarget) => void;
}): ReactElement {
  const metrics = useTeacherMetrics(id);
  const lessons = useTeacherNextLessons(id);
  return (
    <div className={styles.section}>
      <div className={styles.top}>
        <AttentionList
          read={metrics}
          back={back}
          onGo={(target) => (target === "incidents" ? showIncidents() : onGo(target))}
        />
        <NextLessons read={lessons} record={metrics.data} back={back} onWeek={() => onGo("week")} />
      </div>
      <TeacherMetrics teacherName={name} id={id} onStudents={() => onGo("students")} />
    </div>
  );
}

function showIncidents(): void {
  document.querySelector("#ocorrencias-do-docente")?.scrollIntoView({
    block: "center",
    behavior: prefersReducedMotion() ? "auto" : "smooth",
  });
}
