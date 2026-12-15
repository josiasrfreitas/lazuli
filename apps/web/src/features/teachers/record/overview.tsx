"use client";
import type { ReactElement } from "react";
import { prefersReducedMotion } from "~/features/catalog-blocks/use-motion";
import copyPt from "../../../i18n/pt";
import type { AttentionTarget } from "./attention";
import { AttentionList } from "./attention-list";
import { incidentsHeading } from "./indicator-card";
import { IndicatorsBoard } from "./indicators-board";
import { IndicatorsLoading } from "./indicators-loading";
import { NextLessons } from "./next-lessons";
import { PanelError, RecordPanel } from "./panel";
import { useTeacherMetrics, useTeacherNextLessons } from "./queries";
import styles from "./page.module.css";

export type OverviewTarget = Exclude<AttentionTarget, "incidents"> | "week";

/** What needs someone now, what comes next and, below, one card per question. */
export function TeacherOverview({
  id,
  back,
  onGo,
}: {
  id: string;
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
      {metrics.isPending && <IndicatorsLoading />}
      {metrics.isError && !metrics.data && (
        <RecordPanel title={copyPt.indicators}>
          <PanelError
            message={copyPt.couldNotLoadIndicators}
            retry={() => void metrics.refetch()}
          />
        </RecordPanel>
      )}
      {metrics.data && metrics.data.classes.length > 0 && (
        <IndicatorsBoard
          data={metrics.data}
          id={id}
          back={back}
          onStudents={() => onGo("students")}
        />
      )}
    </div>
  );
}

function showIncidents(): void {
  document.querySelector(`#${incidentsHeading}`)?.scrollIntoView({
    block: "center",
    behavior: prefersReducedMotion() ? "auto" : "smooth",
  });
}
