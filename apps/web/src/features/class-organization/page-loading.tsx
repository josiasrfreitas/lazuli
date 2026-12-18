import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { InlineSkeleton } from "@lazuli/ui";
import { FormationProgress } from "~/features/class-formation/progress";
import { WeekHeader } from "./week-header";
import styles from "./formation.module.css";

export function OrganizationLoading({ review = false }: { review?: boolean }): ReactElement {
  if (review)
    return (
      <section className={styles.board} aria-label={copyPt.loadingLinks} aria-busy="true">
        <FormationProgress label={copyPt.seekingTheTiesOfTheSemester} />
        {Array.from({ length: 5 }, (_unused, index) => (
          <div
            key={index}
            aria-hidden="true"
            className="flex items-center gap-3 border-b border-border-subtle px-4 py-3"
          >
            <InlineSkeleton className="size-6 rounded-full" />
            <InlineSkeleton className="h-3 w-36" />
            <InlineSkeleton className="ml-auto h-3 w-24" />
          </div>
        ))}
      </section>
    );
  return (
    <div className={styles.workspace} aria-busy="true">
      <section className={styles.schedule} aria-label={copyPt.weeklyGrid}>
        <table className={styles.week} aria-hidden="true">
          <WeekHeader day="MONDAY" />
        </table>
        <FormationProgress label={copyPt.searchingForPeriodClasses} />
      </section>
    </div>
  );
}
