import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { useQueryState } from "nuqs";
import { ClassPerformanceLoading } from "~/features/assessments/assessment-loading";
import { InlineSkeleton } from "@lazuli/ui";
import { ClassOverviewLoading } from "./class-overview-loading";
import { ClassLessonsLoading, LessonPresenceLoading } from "./class-lessons-loading";
import styles from "./class-page.module.css";

export function ClassPageLoading(): ReactElement {
  const [section] = useQueryState("secao");
  return (
    <div
      className={styles.loadingPage}
      data-lessons={section === "aulas" || undefined}
      data-overview={!section || section === "visao-geral" || section === "alunos" || undefined}
      aria-busy="true"
      aria-label={copyPt.loadingClass}
    >
      <ClassOverviewLoading />
      <div className={styles.loadingBody}>
        {section === "aulas" ? <ClassLessonsLoading /> : <ClassBodyLoading section={section} />}
      </div>
    </div>
  );
}

function ClassBodyLoading({ section }: { section: string | null }): ReactElement {
  if (section === "desempenho") return <ClassPerformanceLoading />;
  if (section === "planejamento")
    return <LessonPresenceLoading label={copyPt.loadingPlanningProgress} />;
  return (
    <div className={styles.dashboard} aria-hidden="true">
      <div className={styles.information}>
        <InlineSkeleton className="h-5 w-32" />
        <InlineSkeleton className="h-7 w-40" />
        <InlineSkeleton className="h-10 w-full" />
      </div>
      <div className={styles.metrics}>
        <InlineSkeleton className="h-5 w-32" />
        <InlineSkeleton className="h-10 w-24" />
        <InlineSkeleton className="h-2 w-full" />
      </div>
      <div className={styles.pending}>
        <InlineSkeleton className="h-12 w-full" />
      </div>
      <div className={styles.roster}>
        <InlineSkeleton className="h-48 w-full" />
      </div>
    </div>
  );
}
