"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { STUDENT_HEALTH_WEIGHTS } from "@lazuli/domain";
import { BookOpen, CalendarCheck, ClipboardList, HeartHandshake, Info } from "lucide-react";
import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
} from "@lazuli/ui";
import { metricNumber } from "./format";
import styles from "./teacher-health-info.module.css";

type Metrics = RouterOutputs["teachers"]["metrics"];
const INDICATORS = [
  {
    key: "attendance",
    title: copyPt.attendance,
    icon: CalendarCheck,
    description: copyPt.compensatedAttendanceAbsencesWeightedDurationLessons,
  },
  {
    key: "grades",
    title: copyPt.learning,
    icon: BookOpen,
    description: copyPt.averageGradesRecordedStudent0100,
  },
  {
    key: "occurrences",
    title: copyPt.incidents,
    icon: ClipboardList,
    description: copyPt.starts100TakesOut10PointsUpMinimumZero,
  },
  {
    key: "interventions",
    title: copyPt.monitoring,
    icon: HeartHandshake,
    description: copyPt.percentageIncidentsLeastOneInterventionLinkedStudent,
  },
] as const;
export function TeacherHealthInfo({ data }: { data: Metrics | undefined }): ReactElement {
  return (
    <Dialog>
      <DialogTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={copyPt.howStudentHealthIsMeasured} />
        }
      >
        <Info aria-hidden="true" />
      </DialogTrigger>
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent className="md:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{copyPt.whatFormsTheScoreOfEachStudent}</DialogTitle>
            <DialogDescription>
              {copyPt.fourIndicatorsHelpIdentifyWhoNeedsCloserMonitoring}
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <div className={styles.body}>
              <HealthComposition />
              <HealthMethods data={data} />
              <p className={styles.interpretation}>
                {copyPt.aHighAverageCanHideIndividualNotAssessmentTeacher}
              </p>
            </div>
          </DialogBody>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function HealthComposition(): ReactElement {
  return (
    <>
      <section className={styles.indicators} aria-label={copyPt.compositionOfTheIndividualScore}>
        <p>{copyPt.theWeightsBelowAreWorthWhenIndicatorsHaveData}</p>
        <dl>
          {INDICATORS.map(({ key, title, icon: Icon, description }) => (
            <div key={key}>
              <dt>
                <Icon aria-hidden="true" />
                <span>{title}</span>
                <strong>{STUDENT_HEALTH_WEIGHTS[key]}%</strong>
              </dt>
              <dd>{description}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className={styles.thresholds} aria-label={copyPt.healthRanges}>
        <div data-tone="success">
          <strong>80–100</strong>
          <span>{copyPt.healthy}</span>
        </div>
        <div data-tone="warning">
          <strong>60–79</strong>
          <span>{copyPt.needsAttention}</span>
        </div>
        <div data-tone="danger">
          <strong>0–59</strong>
          <span>{copyPt.priority}</span>
        </div>
      </section>
    </>
  );
}

function HealthMethods({ data }: { data: Metrics | undefined }): ReactElement {
  return (
    <div className={styles.methods}>
      <HealthCalculation data={data} />
      <details className={styles.method}>
        <summary>{copyPt.whatIfGradesMissingOrThereNoIncidents}</summary>
        <p>{copyPt.anIndicatorWithoutEvidenceComesOutDoesNotParticipate}</p>
        <p>{copyPt.exampleOnlyFrequencyOccurrencesWeightsAvailableBeforeEnteringAverage}</p>
      </details>
      <details className={styles.method}>
        <summary>{copyPt.whatPeriodAndWhatRecordsDoTheyEnter}</summary>
        <p>{copyPt.weUseSameScoreStudentsPageLessonsOtherTeachers}</p>
        <p>{copyPt.incidentsOutsideLessonAppearFollowUpLimitedTheirPerformance}</p>
      </details>
    </div>
  );
}

function HealthCalculation({ data }: { data: Metrics | undefined }): ReactElement {
  const sum = data?.students.reduce((total, student) => total + (student.score ?? 0), 0);
  return (
    <details className={styles.method}>
      <summary>{copyPt.howDoWeGetMiddleScoreStudents}</summary>
      <p>{copyPt.eachStudentHasSameWeightEntersDataOutAverage}</p>
      <section
        className={styles.calculation}
        aria-label={copyPt.calculationOfTheCurrentAverageScore}
      >
        <div>
          <strong>{metricNumber(sum)}</strong>
          <span>{copyPt.sumOfScores}</span>
        </div>
        <span className={styles.operator} aria-label={copyPt.dividedBy}>
          ÷
        </span>
        <div>
          <strong>{data?.coveredStudents ?? "—"}</strong>
          <span>{copyPt.studentsWithData}</span>
        </div>
        <span className={styles.operator} aria-label={copyPt.equals}>
          =
        </span>
        <div className={styles.result}>
          <strong>{metricNumber(data?.score)}</strong>
          <span>{copyPt.averageScore0To100}</span>
        </div>
      </section>
      <div className={styles.coverage}>
        <span>
          {data
            ? formatMessage(
                copyPt.formatOfStudentsIncludedInTheAverage,
                data.coveredStudents,
                data.studentCount,
              )
            : copyPt.theAverageWillAppearWhenTheDataIsLoaded}
        </span>
      </div>
    </details>
  );
}
