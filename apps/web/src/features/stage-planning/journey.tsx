"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement } from "react";

import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  Check,
  Clock3,
  Info,
  Plus,
} from "lucide-react";
import { Badge, Button } from "@lazuli/ui";
import type { ReactNode } from "react";
import { ProgramExplorer } from "./program-explorer";
import { dateLabel, type Planning, type PlannedItem } from "./shared";
import { semesterOutlook, contentGroups, type ContentGroup } from "./outlook-model";
import styles from "./journey.module.css";

const MINUTES_PER_HOUR = 60;
const hours = (minutes: number): string =>
  `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(minutes / MINUTES_PER_HOUR)}h`;
type Outlook = ReturnType<typeof semesterOutlook>;
export function PlanningJourney({
  data,
  onEdit,
  actions,
}: {
  data: Planning;
  actions?: ReactNode;
  onEdit?: ((item: PlannedItem | null) => void) | undefined;
}): ReactElement {
  const outlook = semesterOutlook(data);
  const groups = contentGroups(outlook.journey);
  const [selected, setSelected] = useState<string | null>(null);
  const current = groups.find((group) =>
    group.steps.some((step) => step.item.id === outlook.journey.current?.item.id),
  );
  const next = groups.find((group) =>
    group.steps.some((step) => step.item.id === outlook.journey.next?.item.id),
  );

  return (
    <div className={styles.workspace}>
      <SemesterSummary data={data} outlook={outlook} actions={actions} />
      <JourneyContent
        data={data}
        outlook={outlook}
        groups={groups}
        current={current}
        next={next}
        setSelected={setSelected}
        onEdit={onEdit}
      />
      {selected && (
        <ProgramExplorer
          data={data}
          groups={groups}
          onClose={() => setSelected(null)}
          onEdit={onEdit}
        />
      )}
    </div>
  );
}

function outlookCopy(
  outlook: Outlook,
  individual: boolean,
): {
  title: string;
  explanation: string;
  label: string;
  variant: "success" | "warning" | "neutral" | "info";
} {
  if (outlook.status === "unknown" && !individual)
    return {
      title: outlook.journey.latestLinked
        ? copyPt.followTheProgressOfTheClass
        : copyPt.theGangIsTakingTheirFirstSteps,
      label: copyPt.inFollowUp,
      variant: "neutral",
      explanation: copyPt.asTeacherRecordsClassesYouFollowContentsAreNext,
    };
  if (outlook.status === "unknown")
    return {
      title: copyPt.theStudentsProgressIsStillToBeConfirmed,
      label: copyPt.incompleteData,
      variant: "neutral",
      explanation: outlook.unknownDurations
        ? copyPt.scheduleDoesNotInformDurationAllRemainingLoadCalendar
        : copyPt.thereLessonsOrPreviousContentsWithoutEvaluatingSemesterOff,
    };
  if (outlook.status === "complete")
    return {
      title: copyPt.scheduleCompleted,
      label: copyPt.completedFeminine,
      variant: "success",
      explanation: copyPt.allContentHasRegisteredConclusionTimeSupportRevisionsConsolidation,
    };
  if (outlook.status === "partial")
    return {
      title: copyPt.contentIsInProgressToConfirm,
      label: copyPt.conservativeEstimate,
      variant: "info",
      explanation: copyPt.loadBelowIncludesFullTimePartialWhenCompletionRecorded,
    };
  if (outlook.status === "shortfall")
    return {
      title: formatMessage(
        copyPt.formatAnotherOfLessonTimeIsNeededToCoverThe,
        hours(-outlook.margin),
      ),
      label: copyPt.requiresAdjustment,
      variant: "warning",
      explanation: copyPt.expectedLoadRemainingExceedsTimeAvailableLessonsBeforeClosing,
    };
  if (outlook.status === "tight")
    return {
      title: copyPt.theContentFitsButThereIsNoSlack,
      label: copyPt.noMargin,
      variant: "warning",
      explanation: copyPt.allRemainingTimeCompromisedNewInterruptionsWillRequireAdjustment,
    };
  return {
    title: formatMessage(copyPt.formatThereIsToSpareToFinishTheMaterial, hours(outlook.margin)),
    label: copyPt.accomodatedContent,
    variant: "success",
    explanation: copyPt.expectedLoadRemainsAvailableLessonsSlackAccommodateRhythmSettings,
  };
}
type SemesterSummaryProps = {
  data: Planning;
  outlook: Outlook;
  actions?: ReactNode;
};

function SemesterSummary(props: SemesterSummaryProps): ReactElement {
  const { data, outlook, actions } = props;
  const copy = outlookCopy(outlook, Boolean(data.scope.student));
  const max = Math.max(1, outlook.availableMinutes, outlook.remainingMinutes);
  return (
    <section className={styles.outlook} aria-label={copyPt.conclusionOfContentInTheSemester}>
      <header className={styles.outlookHeader}>
        <div className={styles.outlookStatus}>
          <h3>{copyPt.lessonAvailability}</h3>
          <Badge variant={copy.variant}>{copy.label}</Badge>
        </div>
        <span>
          <CalendarDays size={15} aria-hidden="true" />
          {copyPt.lastLessonWithSeparator} {dateLabel(data.calendar.endOn)}
        </span>
      </header>
      <div className={styles.outlookBody}>
        <div className={styles.conclusion}>
          <h2>{copy.title}</h2>
          <p>{copy.explanation}</p>
        </div>
        <div className={styles.comparison}>
          <div className={styles.measure}>
            <div>
              <span>{data.preview ? copyPt.scheduleLoad : copyPt.remainingContent}</span>
              <strong>
                {outlook.status === "unknown"
                  ? copyPt.toConfirm
                  : `${outlook.partialMinutes ? copyPt.until + " " : ""}${hours(outlook.remainingMinutes)}`}
              </strong>
            </div>
            {outlook.status !== "unknown" && (
              <meter
                min={0}
                max={max}
                value={outlook.remainingMinutes}
                aria-label={formatMessage(
                  copyPt.formatEstimatedTimeForTheRemainingMaterial,
                  hours(outlook.remainingMinutes),
                )}
                className={styles.meter}
              />
            )}
          </div>
          <div className={styles.measure}>
            <div>
              <span>{copyPt.lessonsAvailable}</span>
              <strong>{hours(outlook.availableMinutes)}</strong>
            </div>
            <meter
              min={0}
              max={max}
              value={outlook.availableMinutes}
              aria-label={formatMessage(
                copyPt.formatAvailableLessonTime,
                hours(outlook.availableMinutes),
              )}
              className={styles.meter}
              data-calendar
            />
          </div>
          <p>
            {data.calendar.remainingSessions}{" "}
            {data.calendar.remainingSessions === 1 ? copyPt.plannedMeeting : copyPt.plannedMeetings}{" "}
            {copyPt.untilTheClosing}
          </p>
        </div>
      </div>
      <SummaryFooter data={data} outlook={outlook} actions={actions} />
    </section>
  );
}

function ContentMoment({
  label,
  group,
  detail,
  empty,
  current,
  onOpen,
}: {
  label: string;
  group: ContentGroup | undefined;
  detail: string | null;
  empty: string;
  current?: boolean;
  onOpen: (id: string) => void;
}): ReactElement {
  return (
    <div className={styles.moment} data-current={current || undefined}>
      <h4>
        {momentIcon(current, label)}
        {label}
      </h4>
      {group ? (
        <>
          <button type="button" className={styles.contentLink} onClick={() => onOpen(group.id)}>
            {group.unit} · {group.title}
            <ArrowUpRight size={15} aria-hidden="true" />
          </button>
          <p>{detail}</p>
        </>
      ) : (
        <p>{empty}</p>
      )}
    </div>
  );
}

function JourneyContent({
  data,
  outlook,
  groups,
  current,
  next,
  setSelected,
  onEdit,
}: {
  data: Planning;
  outlook: Outlook;
  groups: ContentGroup[];
  current: ContentGroup | undefined;
  next: ContentGroup | undefined;
  setSelected: (value: string) => void;
  onEdit: ((item: PlannedItem | null) => void) | undefined;
}): ReactElement {
  return (
    <section className={styles.content} aria-label={copyPt.contentPath}>
      <div className={styles.contentHeader}>
        <h3>
          <BookOpen size={18} aria-hidden="true" />
          {data.scope.student
            ? formatMessage(copyPt.formatStudentMaterial, data.scope.stage.name)
            : copyPt.classContent}
        </h3>
        {groups.length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setSelected(current?.id ?? groups[0]!.id)}
          >
            {copyPt.exploreSchedule}
            <ArrowRight aria-hidden="true" />
          </Button>
        )}
      </div>
      <JourneyMoments outlook={outlook} current={current} next={next} setSelected={setSelected} />
      <p className={styles.contextLine}>
        {journeyContext(data, outlook)}
        {data.scope.student && stageCompletionEstimate(data, outlook)}
        {!data.preview &&
          outlook.journey.expected &&
          formatMessage(
            copyPt.formatScheduledThroughTodayAccordingToTheLessonPlan,
            outlook.journey.expected.item.title,
          )}
      </p>
      {onEdit && (
        <Button variant="ghost" size="sm" onClick={() => onEdit(null)}>
          <Plus aria-hidden="true" />
          {copyPt.addActivity}
        </Button>
      )}
    </section>
  );
}

function stageCompletionEstimate(data: Planning, outlook: Outlook): string {
  if (outlook.status === "complete") return " " + copyPt.stageComplete;
  if (
    outlook.status === "unknown" ||
    data.projection.length === 0 ||
    data.projection.some((item) => !item.date)
  )
    return " " + copyPt.completionOfTheStageWithoutAnyPrediction;
  const lastDate = data.projection.at(-1)?.date;
  return lastDate
    ? formatMessage(copyPt.formatExpectedLevelCompletionDate, dateLabel(lastDate))
    : "";
}

function journeyContext(data: Planning, outlook: Outlook): string {
  if (data.preview) return copyPt.preScheduleUndatedContentNeedsAdditionalTimeCalendar;
  return outlook.journey.latestLinked
    ? formatMessage(copyPt.formatLastLessonRecordedOn, dateLabel(outlook.journey.latestLinked.date))
    : copyPt.theLessonsRegisteredWillUpdateThisRoute;
}

function SummaryMethod({ data, outlook }: { data: Planning; outlook: Outlook }): ReactElement {
  return (
    <details className={styles.method}>
      <summary>
        <Info size={14} aria-hidden="true" />
        {copyPt.howThisComparisonWorks}
      </summary>
      <p>
        {copyPt.weAddExpectedDurationContentNotLessonsAvailableUntil}{" "}
        {dateLabel(data.calendar.endOn)}
        {copyPt.suffixExcludingCancellationsDaysWithoutLessonComparisonNotConsidered}
      </p>
      {outlook.status === "unknown" && !data.scope.student && (
        <p>
          {outlook.unknownDurations
            ? copyPt.toEstimateRemainingLoadScheduleWillDurationEachContent
            : copyPt.estimateAvailableWhenRecordsConfirmContentsWorkedPreviousLessons}
        </p>
      )}
    </details>
  );
}

function momentIcon(current: boolean | undefined, label: string): ReactElement {
  if (current) return <Clock3 size={15} aria-hidden="true" />;
  return label === "Último conteúdo trabalhado" ? (
    <Check size={15} aria-hidden="true" />
  ) : (
    <ArrowRight size={15} aria-hidden="true" />
  );
}

function JourneyMoments({
  outlook,
  current,
  next,
  setSelected,
}: {
  outlook: Outlook;
  current: ContentGroup | undefined;
  next: ContentGroup | undefined;
  setSelected: (value: string) => void;
}): ReactElement {
  return (
    <div className={styles.moments}>
      <ContentMoment
        label={copyPt.lastWorkedContent}
        group={current}
        empty="Aguardando o primeiro registro de conteúdo."
        detail={outlook.journey.current?.item.title ?? null}
        onOpen={setSelected}
      />
      <ContentMoment
        label={copyPt.next2}
        group={next}
        current
        empty={current ? copyPt.scheduleComplete : copyPt.scheduleNotYetAvailable}
        detail={outlook.journey.next?.item.title ?? null}
        onOpen={setSelected}
      />
    </div>
  );
}

function SummaryFooter({
  data,
  outlook,
  actions,
}: {
  data: Planning;
  outlook: Outlook;
  actions?: ReactNode;
}): ReactElement {
  return (
    <div className={styles.summaryFooter}>
      <SummaryMethod data={data} outlook={outlook} />
      {actions}
    </div>
  );
}
