"use client";
import Link from "next/link";
import type { ReactElement, ReactNode } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { InlineSkeleton, cn, useArrival } from "@lazuli/ui";
import { CardFailed, CardFrame, Stat } from "~/features/analytics/card-frame";
import cards from "~/features/analytics/cards.module.css";
import { Meter } from "~/features/analytics/meter";
import { formatDateOnlyBR } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../../i18n/format-message";
import copyPt from "../../../../i18n/pt";
import type { StudentEnrollment } from "../logic";
import { recordCard } from "./card-meta";
import { StatLoading } from "./loading-parts";
import { stagePeriod, stagesAround } from "./stage-model";
import type { StageCardsData } from "./attendance-card";
import styles from "./pedagogy-cards.module.css";

/** A stage of any enrollment; a personalized one keeps its own plan. */
export type StageStep = StudentEnrollment["progress"][number] & { planHref: string | null };
type Reached = { date: string; text: string };
type StageReading = {
  given: number;
  remaining: number;
  endsOn: string;
  latest: Reached | null;
};

export function StageCardFrame({
  id,
  name,
  reading,
  around,
  failure,
}: {
  id: string;
  name: string | null;
  reading: StageReading | undefined;
  around: { previous: StageStep[]; next: StageStep[] } | undefined;
  failure?: ReactNode;
}): ReactElement {
  return (
    <CardFrame
      card={recordCard(`stage-${id}`, {
        title: copyPt.whereInTheStage,
        description: copyPt.recordedLessonsUntilToday,
      })}
      period={name}
    >
      <div className={styles.short} aria-busy={!reading && !failure}>
        {failure ?? (
          <>
            <StageNumbers reading={reading} />
            <StageFacts reading={reading} around={around} />
          </>
        )}
      </div>
    </CardFrame>
  );
}

/** Reads the class calendar and what was taught, apart from the cards the stage itself answers. */
export function StageCard({
  id,
  stage,
  enrollment,
  steps,
}: {
  id: string;
  stage: StageCardsData;
  enrollment: StudentEnrollment;
  steps: StageStep[];
}): ReactElement {
  const { planning, progress, latest, failed, retry } = useStageReading(enrollment, stage);
  const current = enrollment.progress.find((row) => row.id === stage.progressId);
  const ready = planning && progress;
  return (
    <StageCardFrame
      id={id}
      name={stage.stage}
      reading={
        ready
          ? {
              given: stage.attendance.lessons.length,
              remaining: planning.calendar.remainingSessions,
              endsOn: planning.calendar.endOn,
              latest,
            }
          : undefined
      }
      around={current ? stagesAround(steps, current) : { previous: [], next: [] }}
      failure={failed && !ready ? <CardFailed retry={retry} /> : undefined}
    />
  );
}

function useStageReading(
  enrollment: StudentEnrollment,
  stage: StageCardsData,
): {
  planning: RouterOutputs["planning"]["detail"] | undefined;
  progress: boolean;
  latest: Reached | null;
  failed: boolean;
  retry: () => void;
} {
  const classId = enrollment.class.id;
  // Only a PPT class plans per student; every other class shares one plan and one record.
  const personalized = enrollment.class.scheduleType === "PERSONALIZED";
  const planning = trpc.planning.detail.useQuery(
    { classId, ...(personalized ? { progressId: stage.progressId } : {}) },
    { retry: false },
  );
  const records = trpc.classRecords.progress.useQuery(
    { classId },
    { retry: false, enabled: !personalized },
  );
  const latest = personalized
    ? ownContent(planning.data)
    : records.data?.latest && reached(records.data.latest.date, records.data.latest);
  return {
    planning: planning.data,
    progress: personalized || Boolean(records.data),
    latest: latest ?? null,
    failed: planning.isError || records.isError,
    retry: () => {
      void planning.refetch();
      if (!personalized) void records.refetch();
    },
  };
}

/** What the student's own lessons reached last: a PPT class has no shared record. */
function ownContent(planning: RouterOutputs["planning"]["detail"] | undefined): Reached | null {
  const record = planning?.records[0];
  if (!record) return null;
  const { reference, pageFrom, pageTo } = record.content;
  return reached(record.date, { reference, page: pageTo ?? pageFrom });
}

function reached(
  date: string,
  { reference, page }: { reference: string | null; page: number | null },
): Reached | null {
  const text = [reference, page === null ? null : formatMessage(copyPt.formatPageReached, page)]
    .filter(Boolean)
    .join(", ");
  return text ? { date, text } : null;
}

function StageNumbers({ reading }: { reading: StageReading | undefined }): ReactElement {
  const total = reading ? reading.given + reading.remaining : 0;
  return (
    <>
      <dl className={cards.stats}>
        {reading ? (
          <Stat
            lead
            label={copyPt.lessonsGiven}
            value={reading.given}
            format={(value) => formatMessage(copyPt.formatCountOf, Math.round(value), total)}
            detail={formatMessage(copyPt.formatExpectedEnd, formatDateOnlyBR(reading.endsOn))}
          />
        ) : (
          <StatLoading lead detail label={copyPt.lessonsGiven} />
        )}
      </dl>
      <Meter
        value={reading && total > 0 ? reading.given / total : null}
        {...(reading
          ? { label: formatMessage(copyPt.formatLessonsGivenOf, reading.given, total) }
          : {})}
      />
    </>
  );
}

function StageFacts({
  reading,
  around,
}: {
  reading: StageReading | undefined;
  around: { previous: StageStep[]; next: StageStep[] } | undefined;
}): ReactElement {
  const arrival = useArrival(Boolean(reading));
  const loading = <InlineSkeleton className="w-48 max-w-full" />;
  return (
    <dl className={styles.stageFacts}>
      <div>
        <dt>{copyPt.lastContent}</dt>
        <dd className={arrival}>{reading ? latestText(reading.latest) : loading}</dd>
      </div>
      <div>
        <dt>{copyPt.beforeThisStage}</dt>
        <dd className={cn(arrival)}>
          {reading && around ? (
            around.previous.length > 0 ? (
              <Steps steps={around.previous} />
            ) : (
              copyPt.firstStageAtTheSchool
            )
          ) : (
            loading
          )}
        </dd>
      </div>
      {reading && around && around.next.length > 0 && (
        <div className={arrival}>
          <dt>{copyPt.afterThisStage}</dt>
          <dd>
            <Steps steps={around.next} />
          </dd>
        </div>
      )}
    </dl>
  );
}

function latestText(latest: Reached | null): string {
  return latest ? `${latest.text} (${formatDateOnlyBR(latest.date)})` : copyPt.noLessonRecordYet;
}

function Steps({ steps }: { steps: StageStep[] }): ReactElement {
  return (
    <ul className={styles.steps}>
      {steps.map((step) => (
        <li key={step.id}>
          {step.planHref ? (
            <Link
              href={step.planHref}
              aria-label={formatMessage(copyPt.formatViewTeachingPlanFor, step.stage)}
            >
              {step.stage}
            </Link>
          ) : (
            step.stage
          )}
          , {stagePeriod(step.startDate, step.endDate)}
        </li>
      ))}
    </ul>
  );
}
