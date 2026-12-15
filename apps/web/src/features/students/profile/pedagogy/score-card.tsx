"use client";
import type { ReactElement } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { studentHealthLevel, type StudentHealthIndicator } from "@lazuli/domain";
import {
  Badge,
  Button,
  InlineSkeleton,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  cn,
  useArrival,
} from "@lazuli/ui";
import { CardFailed, CardFrame, TweenedValue } from "~/features/analytics/card-frame";
import { Meter, type Tone } from "~/features/analytics/meter";
import { formatMessage } from "../../../../i18n/format-message";
import copyPt from "../../../../i18n/pt";
import { recordCard } from "./card-meta";
import { heaviestLoss, scoreParts, type ScorePart } from "./score-parts";
import styles from "./score-card.module.css";

type Health = RouterOutputs["students"]["health"];

/** Same words and variants as "Saúde do vínculo" in the overview. */
const LEVELS = {
  HEALTHY: { label: copyPt.healthyLink, variant: "success" },
  ATTENTION: { label: copyPt.needsAttention3, variant: "warning" },
  PRIORITY: { label: copyPt.priorityMonitoring, variant: "destructive" },
  INSUFFICIENT_DATA: { label: copyPt.inTraining, variant: "neutral" },
} as const;
/** The same bands as the score, so a bar only warns where the score itself would. */
const TONES: Record<keyof typeof LEVELS, Tone> = {
  HEALTHY: "info",
  ATTENTION: "warning",
  PRIORITY: "danger",
  INSUFFICIENT_DATA: "muted",
};
const LABELS: Record<StudentHealthIndicator, string> = {
  attendance: copyPt.attendance,
  grades: copyPt.grades,
  occurrences: copyPt.incidents,
  interventions: copyPt.interventions,
};
const LINKS: Record<StudentHealthIndicator, string> = {
  attendance: copyPt.viewAttendance2,
  grades: copyPt.seeGrades,
  occurrences: copyPt.goToIncidents,
  interventions: copyPt.goToIncidents,
};
const KEYS: readonly StudentHealthIndicator[] = [
  "attendance",
  "grades",
  "occurrences",
  "interventions",
];
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const listed = new Intl.ListFormat("pt-BR", { type: "conjunction" });
const whole = (value: number): string => String(Math.round(value));
const lowerLabel = (key: StudentHealthIndicator): string => LABELS[key].toLocaleLowerCase("pt-BR");

/** "Por que o score está assim?": the overview's number, split into parts that add up to it. */
export function ScoreCard({
  health,
  failed = false,
  retry,
  onInspect,
  recovered = false,
}: {
  health: Health | undefined;
  /** The stage card replaces the units by their recovery; the score counts every grade. */
  recovered?: boolean;
  failed?: boolean;
  retry?: () => void;
  onInspect?: (key: StudentHealthIndicator) => void;
}): ReactElement {
  const parts = health ? scoreParts(health) : [];
  return (
    <CardFrame
      card={recordCard("score", {
        title: copyPt.whyTheScoreIsThisWay,
        description: copyPt.indicatorPointsAddUp,
      })}
      period={
        health && !health.from ? copyPt.noEnrollmentInTheCurrentPeriod : copyPt.currentSemester
      }
      actions={health && <Cause {...{ parts, health, onInspect }} />}
    >
      {failed && !health && retry ? (
        <CardFailed retry={retry} />
      ) : (
        <div className={styles.score} aria-busy={!health}>
          <Reading health={health} />
          <TooltipProvider delay={150}>
            <ul className={styles.parts}>
              {KEYS.map((key) => (
                <Part
                  key={key}
                  name={key}
                  part={parts.find((part) => part.key === key)}
                  health={health}
                  recovered={recovered}
                />
              ))}
            </ul>
          </TooltipProvider>
        </div>
      )}
    </CardFrame>
  );
}

function Reading({ health }: { health: Health | undefined }): ReactElement {
  const arrival = useArrival(Boolean(health));
  const level = health && LEVELS[health.level];
  return (
    <div className={styles.reading}>
      <p>
        {health ? (
          <strong className={arrival}>
            {health.score === null ? "—" : <TweenedValue value={health.score} format={whole} />}
          </strong>
        ) : (
          <strong>
            <InlineSkeleton shape="block" className="h-7 w-12" />
          </strong>
        )}
        <span>/100</span>
      </p>
      {level ? (
        <span className={arrival}>
          <Badge variant={level.variant}>{level.label}</Badge>
        </span>
      ) : (
        <InlineSkeleton shape="block" className="h-5.25 w-28" />
      )}
    </div>
  );
}

function Part({
  name,
  part,
  health,
  recovered,
}: {
  name: StudentHealthIndicator;
  part: ScorePart | undefined;
  health: Health | undefined;
  recovered: boolean;
}): ReactElement {
  const arrival = useArrival(Boolean(part));
  const score = part?.score;
  const counts = part && score !== null;
  return (
    <li data-missing={score === null || undefined}>
      <Tooltip>
        <TooltipTrigger
          render={<button type="button" className={styles.points} />}
          disabled={!part}
        >
          <span>{LABELS[name]}</span>
          {part ? <Points part={part} arrival={arrival} /> : <InlineSkeleton className="w-20" />}
        </TooltipTrigger>
        {part && <TooltipContent>{calculation(part)}</TooltipContent>}
      </Tooltip>
      <Meter
        value={counts ? (part.max - part.lost) / part.max : null}
        tone={TONES[studentHealthLevel(score ?? null)]}
      />
      <p className={styles.fact}>
        {health ? (
          <span className={arrival}>{fact(name, { ...health, recovered })}</span>
        ) : (
          <InlineSkeleton className="w-40 max-w-full" />
        )}
        {counts && <WeightChange part={part} arrival={arrival} />}
      </p>
    </li>
  );
}

/** Said only when an indicator without data passed its weight on to the others. */
function WeightChange({
  part: { max, weight },
  arrival,
}: {
  part: ScorePart;
  arrival: string | undefined;
}): ReactElement | null {
  if (max === weight) return null;
  return (
    <small className={arrival}>{formatMessage(copyPt.formatWeightChanged, max, weight)}</small>
  );
}

function Points({
  part: { score, max, lost },
  arrival,
}: {
  part: ScorePart;
  arrival: string | undefined;
}): ReactElement {
  if (score === null) return <span className={arrival}>{copyPt.indicatorWithoutData}</span>;
  const [before, after] = formatMessage(copyPt.formatPointsOf, "|", max).split("|");
  return (
    <span className={arrival}>
      {before}
      <strong>
        <TweenedValue value={max - lost} format={whole} />
      </strong>
      {after}
    </span>
  );
}

function calculation({ score, weight, max, lost }: ScorePart): string {
  if (score === null) return formatMessage(copyPt.formatWeightLeftOut, weight);
  const grade = number.format(score);
  if (lost === 0) return formatMessage(copyPt.formatIndicatorKeepsPoints, grade, max);
  if (lost === 1) return formatMessage(copyPt.formatIndicatorTakesOnePoint, grade, max);
  return formatMessage(copyPt.formatIndicatorTakesPoints, grade, max, lost);
}

function fact(key: StudentHealthIndicator, health: Health & { recovered: boolean }): string {
  const score = health.indicators.find((row) => row.key === key)?.score ?? null;
  if (key === "attendance") return attendanceFact(score, health.heldSessions);
  if (key === "grades") return gradesFact(score, health);
  return key === "occurrences" ? occurrencesFact(score, health) : interventionsFact(health);
}

/** Says the number the points come from, so it never seems to contradict the stage's average. */
function gradesFact(
  score: number | null,
  { gradeCount: count, recovered }: Health & { recovered: boolean },
): string {
  if (score === null) return copyPt.noGradeRecordedYet;
  const average = number.format(score);
  if (count === 1) return formatMessage(copyPt.averageOfOneGrade, average);
  return formatMessage(
    recovered ? copyPt.formatAverageWithRecovery : copyPt.formatAverageOfGrades,
    average,
    count,
  );
}

function attendanceFact(score: number | null, lessons: number): string {
  if (score === null) return copyPt.noConfirmedAttendanceYet;
  return lessons === 1
    ? formatMessage(copyPt.formatAttendanceInOneLesson, number.format(score))
    : formatMessage(copyPt.formatAttendanceInLessons, number.format(score), lessons);
}

function occurrencesFact(score: number | null, { occurrenceCount }: Health): string {
  if (score === null) return copyPt.countsFromTheFirstLesson;
  if (occurrenceCount === 0) return copyPt.noIncidentInLessons;
  return occurrenceCount === 1
    ? copyPt.oneIncidentInLessons
    : formatMessage(copyPt.formatIncidentsInLessons, occurrenceCount);
}

function interventionsFact({ occurrenceCount, accompaniedOccurrences }: Health): string {
  if (occurrenceCount === 0) return copyPt.noIncidentToFollowUp;
  return occurrenceCount === 1
    ? formatMessage(copyPt.formatOneIncidentFollowedUp, accompaniedOccurrences)
    : formatMessage(copyPt.formatOfIncidentsFollowedUp, accompaniedOccurrences, occurrenceCount);
}

/** What pulls the score down the most, and what is missing when fewer than four indicators count. */
function Cause({
  parts,
  health,
  onInspect,
}: {
  parts: ScorePart[];
  health: Health;
  onInspect: ((key: StudentHealthIndicator) => void) | undefined;
}): ReactElement {
  const arrival = useArrival(true);
  const target = heaviestLoss(parts);
  const missing = parts.filter((part) => part.score === null);
  if (health.score === null)
    return (
      <div className={cn(styles.cause, arrival)}>
        <p>{copyPt.scoreAppearsWithTheFirstRecord}</p>
      </div>
    );
  return (
    <div className={cn(styles.cause, arrival)}>
      {target ? (
        <p>
          {copyPt.whatPullsTheScoreDown} <strong>{lowerLabel(target.key)}</strong>,{" "}
          {target.lost === 1
            ? copyPt.lessOnePoint
            : formatMessage(copyPt.formatLessPoints, target.lost)}{" "}
          <Button size="inline" variant="text" onClick={() => onInspect?.(target.key)}>
            {LINKS[target.key]}
          </Button>
        </p>
      ) : (
        <p>{copyPt.noIndicatorTakesPoints}</p>
      )}
      {missing.length > 0 && (
        <p>
          {formatMessage(
            copyPt.formatWeightShared,
            parts.length - missing.length,
            parts.length,
            listed.format(missing.map((part) => lowerLabel(part.key))),
          )}
        </p>
      )}
    </div>
  );
}
