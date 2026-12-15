import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { Button, cn, useArrival } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { gradeAverage } from "~/features/assessments/grade-average";
import { gradeLabel } from "~/features/assessments/shared";
import { StudentAssessmentsDialog } from "./student-assessments-dialog";
import { MetricHeading } from "./metric-heading";
import { MetricReadingLoading } from "./student-loading";

export function EnrollmentGradeAverage({
  progressId,
  studentId,
  studentName,
}: {
  progressId?: string | undefined;
  studentId: string;
  studentName: string;
}): ReactElement {
  const query = trpc.assessments.byProgress.useQuery(
    { progressId: progressId ?? "" },
    { enabled: Boolean(progressId) },
  );
  return (
    <section
      aria-label={copyPt.overallAverageOfCurrentStage}
      className="flex min-w-0 flex-col gap-2 border-l border-border/60 pl-4 sm:pl-5"
    >
      <MetricHeading label={copyPt.overallAverage}>
        {copyPt.arithmeticAverageAllGradesReleasedCurrentAreOutCalculation}
      </MetricHeading>
      <GradeAverageContent
        pending={Boolean(progressId) && query.isPending}
        error={query.isError}
        grades={query.data?.grades ?? []}
        retry={() => void query.refetch()}
      />
      <div className="mt-auto pt-1">
        <StudentAssessmentsDialog
          studentId={studentId}
          studentName={studentName}
          progressId={progressId}
        />
      </div>
    </section>
  );
}

function GradeAverageContent({
  pending,
  error,
  grades,
  retry,
}: {
  pending: boolean;
  error: boolean;
  grades: readonly { score: number }[];
  retry: () => void;
}): ReactElement {
  const arrival = useArrival(!pending);
  if (pending)
    return (
      <div role="status">
        <span className="sr-only">{copyPt.averageLoading}</span>
        <MetricReadingLoading lines={2} />
      </div>
    );
  if (error)
    return (
      <div className="grid gap-1">
        <p className="text-sm text-muted-foreground">{copyPt.averageNotAvailable}</p>
        <Button variant="link" size="compact-responsive" onClick={retry}>
          {copyPt.tryAgain2}
        </Button>
      </div>
    );
  return <GradeAverageReading grades={grades} arrival={arrival} />;
}

function GradeAverageReading({
  grades,
  arrival,
}: {
  grades: readonly { score: number }[];
  arrival: string | undefined;
}): ReactElement {
  return (
    <div className={cn("grid gap-2", arrival)}>
      <p className="font-numeric text-4xl font-semibold leading-none tracking-tight tabular-nums text-heading">
        {gradeLabel(gradeAverage(grades))}
      </p>
      <p className="text-caption text-muted-foreground">
        {grades.length > 0
          ? formatMessage(copyPt.formatGradesCurrentStage, grades.length)
          : copyPt.noGradesReleased}
      </p>
      <p className="text-caption text-muted-foreground">{copyPt.value100PossiblePoints}</p>
    </div>
  );
}
