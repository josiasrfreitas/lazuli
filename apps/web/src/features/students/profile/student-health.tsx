"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { Activity, ChevronDown, Info } from "lucide-react";
import {
  Badge,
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
  InlineSkeleton,
  cn,
  useArrival,
} from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { formatDateOnlyBR } from "~/lib/format";
import { StudentHealthRefresh } from "./health-refresh";
import { ProfileError } from "./profile-shared";
import styles from "./student-overview.module.css";

type Health = RouterOutputs["students"]["health"];
const LABELS = {
  attendance: copyPt.attendance,
  grades: copyPt.grades,
  occurrences: copyPt.incidents,
  interventions: copyPt.interventions,
};
type IndicatorKey = Health["indicators"][number]["key"];
const INDICATORS: readonly IndicatorKey[] = [
  "attendance",
  "grades",
  "occurrences",
  "interventions",
];
const LEVELS = {
  HEALTHY: { label: copyPt.healthyLink, variant: "success" },
  ATTENTION: { label: copyPt.needsAttention3, variant: "warning" },
  PRIORITY: { label: copyPt.priorityMonitoring, variant: "destructive" },
  INSUFFICIENT_DATA: { label: copyPt.inTraining, variant: "neutral" },
} as const;
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

export function StudentHealth({ studentId }: { studentId: string }): ReactElement {
  const query = trpc.students.health.useQuery({ id: studentId }, { staleTime: 0 });
  return (
    <section className={styles.health} aria-labelledby="student-health-title">
      <HealthHeader health={query.data} studentId={studentId} />
      {query.isError && (
        <ProfileError message={copyPt.scoreUnavailable2} onRetry={() => void query.refetch()} />
      )}
      {!query.isError && <HealthReading health={query.data} />}
    </section>
  );
}

function HealthHeader({
  health,
  studentId,
}: {
  health: Health | undefined;
  studentId: string;
}): ReactElement {
  return (
    <header className={styles.sectionHeading}>
      <h2 id="student-health-title">
        <Activity aria-hidden="true" /> {copyPt.linkHealth}
        <StudentHealthRefresh key={studentId} studentId={studentId} />
      </h2>
      {health ? (
        <HealthExplanation health={health} />
      ) : (
        <Button
          size="icon-sm"
          variant="ghost"
          disabled
          aria-label={copyPt.howTheHealthScoreIsCalculated}
        >
          <Info aria-hidden="true" />
        </Button>
      )}
    </header>
  );
}

/** One tree for both states, so the labels hold still and the meter fills from empty. */
function HealthReading({ health }: { health: Health | undefined }): ReactElement {
  const arrival = useArrival(Boolean(health));
  return (
    <div
      aria-busy={!health || undefined}
      aria-label={health ? undefined : copyPt.calculatingBondHealth}
    >
      <div className={styles.healthReading} data-level={health?.level}>
        <p className={styles.healthNumber}>
          <span className={arrival}>
            {health ? (
              (health.score ?? "—")
            ) : (
              <InlineSkeleton shape="block" className="h-9 w-full" />
            )}
          </span>
          <span>/100</span>
        </p>
        <HealthStatus health={health} arrival={arrival} />
      </div>
      <HealthMeter health={health} />
      <dl className={styles.healthIndicators}>
        {INDICATORS.map((key) => (
          <div key={key}>
            <dt>{LABELS[key]}</dt>
            <dd className={arrival}>
              {health ? indicatorText(health, key) : <InlineSkeleton className="w-20 max-w-full" />}
            </dd>
          </div>
        ))}
      </dl>
      <p className={cn(styles.supporting, arrival)}>
        {health ? healthPeriod(health) : <InlineSkeleton className="w-56 max-w-full" />}
      </p>
    </div>
  );
}

function HealthStatus({
  health,
  arrival,
}: {
  health: Health | undefined;
  arrival: string | undefined;
}): ReactElement {
  if (!health)
    return (
      <div className={styles.healthStatus}>
        <InlineSkeleton shape="block" className="h-5.25 w-28" />
        <span>
          <InlineSkeleton className="w-32" />
        </span>
      </div>
    );
  const level = LEVELS[health.level];
  return (
    <div className={cn(styles.healthStatus, arrival)}>
      <Badge variant={level.variant}>{level.label}</Badge>
      <span>
        {health.score === null ? copyPt.waitingForPeriodRecords : copyPt.studentHealthScore}
      </span>
    </div>
  );
}

/** The track keeps its place without a score; only a real score is announced as a measurement. */
function HealthMeter({ health }: { health: Health | undefined }): ReactElement {
  const score = health?.score ?? null;
  return (
    <meter
      className={styles.healthMeter}
      data-level={health?.level}
      min={0}
      max={100}
      value={score ?? 0}
      aria-hidden={score === null || undefined}
      aria-label={
        score === null ? undefined : formatMessage(copyPt.formatEnrollmentHealthOutOf100, score)
      }
    />
  );
}

function healthPeriod(health: Health): string {
  const period = health.from ? copyPt.currentSchoolPeriod : copyPt.noEnrollmentInTheCurrentPeriod;
  if (health.score === null) return period;
  return period + formatMessage(copyPt.formatOf4IndicatorsAvailable, health.availableIndicators);
}

function indicatorText(health: Health, key: IndicatorKey): string {
  const indicator = health.indicators.find((item) => item.key === key);
  return indicator ? indicatorValue(health, indicator) : copyPt.noData;
}

function indicatorValue(health: Health, indicator: Health["indicators"][number]): string {
  if (indicator.key === "occurrences")
    return indicator.score === null
      ? copyPt.noRecords
      : formatMessage(copyPt.formatInThePeriod, health.occurrenceCount);
  if (indicator.key === "interventions")
    return health.occurrenceCount
      ? formatMessage(
          copyPt.formatOfIncidentsFollowedUp,
          health.accompaniedOccurrences,
          health.occurrenceCount,
        )
      : copyPt.notApplicable;
  if (indicator.score === null) return copyPt.noData;
  return `${number.format(indicator.score)}${indicator.key === "attendance" ? "%" : " / 100"}`;
}

function HealthExplanation({ health }: { health: Health }): ReactElement {
  return (
    <Dialog>
      <DialogTrigger
        render={<Button size="icon-sm" variant="ghost" />}
        aria-label={copyPt.howTheHealthScoreIsCalculated}
      >
        <Info aria-hidden="true" />
      </DialogTrigger>
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent className="md:max-w-2xl" data-student-dialog-motion>
          <DialogHeader>
            <DialogTitle>{copyPt.howTheScoreIsCalculated}</DialogTitle>
            <DialogDescription>
              {copyPt.weightedAverageAvailableIndicatorsScale0100}
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <div className={styles.scoreExplanation}>
              <p>
                {health.from
                  ? formatMessage(
                      copyPt.formatTrackingFromToForEnrollmentsInTheCurrentAcademic,
                      formatDateOnlyBR(health.from),
                      formatDateOnlyBR(health.through),
                    )
                  : copyPt.theCalculationBeginsWhenThereEnrollmentCurrentSchoolPeriod}
              </p>
              <HealthScoreBands />
              <HealthRules health={health} />
              <p className={styles.supporting}>
                {copyPt.indicatorsWithoutDataOffAverageTheirWeightsRedistributed}
              </p>
              <p className={styles.supporting}>
                {copyPt.initialCriteriaFollowUpScoreHelpsRecordsGiveContext}
              </p>
            </div>
          </DialogBody>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function HealthScoreBands(): ReactElement {
  return (
    <ul className={styles.scoreBands} aria-label={copyPt.scoreTracks}>
      <li>
        <strong>80–100</strong>
        <span>{copyPt.healthyLink}</span>
      </li>
      <li>
        <strong>60–79</strong>
        <span>{copyPt.needsAttention3}</span>
      </li>
      <li>
        <strong>{copyPt.under60}</strong>
        <span>{copyPt.priorityMonitoring}</span>
      </li>
    </ul>
  );
}

function HealthRules({ health }: { health: Health }): ReactElement {
  return (
    <dl className={styles.scoreRules}>
      {health.indicators.map((indicator) => (
        <div key={indicator.key}>
          <dt>
            <strong>{LABELS[indicator.key]}</strong>
            <span>
              {copyPt.weight} {indicator.weight}%
            </span>
          </dt>
          <dd className={styles.scoreRuleResult}>
            <strong>
              {indicator.score === null ? copyPt.noData : `${number.format(indicator.score)} / 100`}
            </strong>
          </dd>
          <dd className={styles.scoreRuleDetails}>
            <details>
              <summary>
                {copyPt.howItIsCalculated} <ChevronDown aria-hidden="true" />
              </summary>
              <p>{indicatorDescription(indicator.key)}</p>
              <p>{indicatorEvidence(health, indicator.key)}</p>
            </details>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function indicatorDescription(key: Health["indicators"][number]["key"]): string {
  switch (key) {
    case "attendance": {
      return copyPt.percentageAttendanceLessonsConfirmedAttendanceMinutesResetsLinkedAbsences;
    }
    case "grades": {
      return copyPt.averageGradesReleasedCurrentSchoolPeriodAreLeftOut;
    }
    case "occurrences": {
      return copyPt.part100PointsDiscount10PerItOutCalculation;
    }
    case "interventions": {
      return copyPt.percentageIncidentsPeriodLinkedLeastOneMonitoringIncreasesIndicator;
    }
  }
}

function indicatorEvidence(health: Health, key: Health["indicators"][number]["key"]): string {
  switch (key) {
    case "attendance": {
      return formatMessage(copyPt.formatLessonsWithConfirmedAttendance, health.heldSessions);
    }
    case "grades": {
      return formatMessage(copyPt.formatGradesRecorded, health.gradeCount);
    }
    case "occurrences": {
      return formatMessage(copyPt.formatIncidentsRecorded, health.occurrenceCount);
    }
    case "interventions": {
      return formatMessage(
        copyPt.formatLinkedInterventionsCoveringOfIncidents,
        health.interventionCount,
        health.accompaniedOccurrences,
        health.occurrenceCount,
      );
    }
  }
}
