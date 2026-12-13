"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { lazy, useRef, useState, type ReactElement, type RefObject } from "react";
import { ArrowRight, HeartPulse } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import { Button, InlineSkeleton } from "@lazuli/ui";
import { TeacherClassIndicators } from "./teacher-class-indicators";
import { TeacherDialogBoundary } from "./teacher-dialog-boundary";
import { TeacherOccurrencePreview } from "./teacher-occurrence-preview";
import { TeacherHealthInfo } from "./teacher-health-info";
import { TeacherHealthCoverage } from "./teacher-health-context";
import { TeacherHealthDistribution } from "./teacher-health-distribution";
import { trpc } from "~/lib/trpc";
import type { MetricDetail } from "./teacher-metric-details";
import { HealthScoreValue } from "./health-score-value";
import styles from "./teacher-overview.module.css";

const TeacherMetricDetails = lazy(async () => {
  const { TeacherMetricDetails } = await import("./teacher-metric-details");
  return { default: TeacherMetricDetails };
});
const TeacherOccurrencesDialog = lazy(async () => {
  const { TeacherOccurrencesDialog } = await import("./teacher-occurrences-dialog");
  return { default: TeacherOccurrencesDialog };
});

export function TeacherMetrics({
  teacherName,
  id,
  onStudents,
}: {
  id: string;
  teacherName: string | null;
  onStudents: () => void;
}): ReactElement {
  const query = trpc.teachers.metrics.useQuery(
    { id },
    { staleTime: 60_000, refetchOnWindowFocus: false },
  );
  const [detail, setDetail] = useState<MetricDetail | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const data = query.data;
  const pending = !data && !query.isError;
  const open = (next: MetricDetail, button: HTMLButtonElement): void => {
    trigger.current = button;
    setDetail(next);
  };
  return (
    <div className={styles.overview} data-expanded={query.isError || undefined}>
      {query.isError && <MetricError retry={() => void query.refetch()} />}
      <div className={styles.overviewGrid} aria-busy={pending} data-loading={pending || undefined}>
        <TeacherHealthCard
          data={data}
          pending={pending}
          onDetails={(button) => open("health", button)}
          onStudents={onStudents}
        />
        <TeacherOccurrencePreview
          data={data}
          pending={pending}
          onDetails={(button) => open("followup", button)}
        />
        <TeacherClassIndicators
          teacherName={teacherName}
          kind="learning"
          data={data}
          pending={pending}
          onDetails={(button) => open("learning", button)}
        />
        <TeacherClassIndicators
          teacherName={teacherName}
          kind="attendance"
          data={data}
          pending={pending}
          onDetails={(button) => open("attendance", button)}
        />
      </div>
      <MetricDetailsPanel
        detail={detail}
        data={data}
        onClose={() => setDetail(null)}
        returnFocus={trigger}
      />
    </div>
  );
}
function TeacherHealthCard({
  data,
  pending,
  onDetails,
  onStudents,
}: {
  data: RouterOutputs["teachers"]["metrics"] | undefined;
  pending: boolean;
  onDetails: (button: HTMLButtonElement) => void;
  onStudents: () => void;
}): ReactElement {
  return (
    <section className={styles.metricCard} data-health aria-label={copyPt.studentsHealth}>
      <div className={styles.cardHeading}>
        <h2>
          <HeartPulse />
          {copyPt.studentsHealth}
        </h2>
        <TeacherHealthInfo data={data} />
      </div>
      <div className={styles.reading}>
        <strong>
          {pending ? (
            <InlineSkeleton shape="block" className="h-8 w-20" />
          ) : (
            <HealthScoreValue value={data?.score} />
          )}
        </strong>
        <span>{copyPt.averageScore}</span>
      </div>
      <p>
        {data
          ? formatMessage(copyPt.formatOfStudentsWithData, data.coveredStudents, data.studentCount)
          : copyPt.averageIndividualScoresWithoutDoublingStudents}
      </p>
      <TeacherHealthDistribution data={data} pending={pending} />
      {data && <TeacherHealthCoverage data={data} />}
      <div className={`${styles.cardAction} flex flex-wrap items-center justify-between gap-1`}>
        <Button
          variant="link"
          size="sm"
          disabled={!data}
          onClick={(event) => onDetails(event.currentTarget)}
        >
          {copyPt.seeDetailsOfTheScores} <ArrowRight aria-hidden="true" />
        </Button>
        <Button variant="ghost" size="sm" disabled={!data} onClick={onStudents}>
          {copyPt.viewStudentsPerClass}
        </Button>
      </div>
    </section>
  );
}
function MetricDetailsPanel({
  detail,
  data,
  onClose,
  returnFocus,
}: {
  detail: MetricDetail | null;
  data: RouterOutputs["teachers"]["metrics"] | undefined;
  onClose: () => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}): ReactElement | null {
  if (!detail || !data) return null;
  return (
    <TeacherDialogBoundary title={copyPt.indicatorDetails} onClose={onClose}>
      {detail === "followup" ? (
        <TeacherOccurrencesDialog data={data} onClose={onClose} returnFocus={returnFocus} />
      ) : (
        <TeacherMetricDetails
          key={detail}
          data={data}
          detail={detail}
          onClose={onClose}
          returnFocus={returnFocus}
        />
      )}
    </TeacherDialogBoundary>
  );
}

function MetricError({ retry }: { retry: () => void }): ReactElement {
  return (
    <div role="alert" className={styles.error}>
      <p>{copyPt.couldNotUpdateIndicators}</p>
      <Button size="sm" variant="secondary" onClick={retry}>
        {copyPt.tryAgain2}
      </Button>
    </div>
  );
}
