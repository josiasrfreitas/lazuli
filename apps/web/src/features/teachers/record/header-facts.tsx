"use client";
import type { ReactElement } from "react";
import { InlineSkeleton } from "@lazuli/ui";
import { cn } from "@lazuli/ui/lib/utils";
import motion from "~/features/catalog-blocks/motion.module.css";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { hoursText, studentCount } from "./format";
import { useTeacherAgenda, useTeacherMetrics } from "./queries";
import styles from "./page.module.css";

/** "4 turmas · 42 alunos · 11 h por semana": the load, beside the name. */
export function HeaderFacts({ id }: { id: string }): ReactElement | null {
  const metrics = useTeacherMetrics(id);
  const agenda = useTeacherAgenda(id);
  if (metrics.isPending || agenda.isPending) return <HeaderFactsLoading />;
  const classes = metrics.data?.classes.length;
  if (!metrics.data || !classes) return null;
  return (
    <p className={cn(styles.headerFacts, motion.enter)}>
      {[
        formatMessage(classes === 1 ? copyPt.formatClassCount : copyPt.formatClasses, classes),
        studentCount(metrics.data.studentCount),
        agenda.data && formatMessage(copyPt.formatPerWeek, hoursText(agenda.data.minutes)),
      ]
        .filter(Boolean)
        .join(" · ")}
    </p>
  );
}

export function HeaderFactsLoading(): ReactElement {
  return (
    <p className={styles.headerFacts}>
      <InlineSkeleton className="w-56 max-w-full" />
    </p>
  );
}
