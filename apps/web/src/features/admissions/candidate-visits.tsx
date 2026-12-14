"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import { useState } from "react";
import {
  ArrowUpRight,
  CalendarDays,
  CalendarPlus,
  Clock3,
  FileCheck2,
  FileUp,
  MapPin,
  MoreHorizontal,
  UserRound,
  Video,
} from "lucide-react";
import {
  ToastAlert,
  Badge,
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  PopoverClose,
} from "@lazuli/ui";
import { PlacementVisitDialog } from "./placement-assessment";
import { VisitDialog } from "./visit-dialog";
import { OutcomeDialog } from "./visit-outcome";
import { dateLabel, dateOnly, visitLabels, type Candidate } from "./labels";
import { placementHasStarted, placementStatus } from "./placement-state";
import styles from "./lead-workspace.module.css";

type Visit = Candidate["visits"][number];
type VisitAction = { kind: "outcome" | "cancel" | "reschedule"; visit: Visit };
const variants = {
  ATTENDED: "success",
  ABSENT: "warning",
  SCHEDULED: "neutral",
  CANCELLED: "neutral",
} as const;

type ScheduleKind = "trial" | "placement";

function groupedVisits(candidate: Candidate): { featured: Visit | undefined; others: Visit[] } {
  const visits = [...candidate.visits].toSorted((left, right) => {
    const status = Number(right.status === "SCHEDULED") - Number(left.status === "SCHEDULED");
    const time =
      left.date.getTime() - right.date.getTime() || left.startTime.localeCompare(right.startTime);
    return status || (left.status === "SCHEDULED" ? time : -time);
  });
  // Almost every lead has one meeting at a time: the next one leads the rail, the rest stay listed.
  const featured = visits[0]?.status === "SCHEDULED" ? visits[0] : undefined;
  const others = featured ? visits.slice(1) : visits;
  return { featured, others };
}

export function CandidateVisits({
  candidate,
  active,
  onSchedule,
}: {
  candidate: Candidate;
  active: boolean;
  onSchedule: (kind: ScheduleKind) => void;
}): ReactJSX.Element {
  const [action, setAction] = useState<VisitAction | null>(null);
  const [placement, setPlacement] = useState<{ id: string; upload: boolean } | null>(null);
  const { featured, others } = groupedVisits(candidate);
  const handlers = { onAction: setAction, onPlacement: setPlacement };
  return (
    <>
      {(featured || active || others.length === 0) && (
        <section className={styles.railSection} aria-labelledby="lead-next-step">
          <h2 id="lead-next-step">{featured ? copyPt.leadNextMeeting : copyPt.nextStep}</h2>
          {featured ? (
            <ol className={styles.featured}>
              <CandidateVisitItem visit={featured} candidate={candidate} featured {...handlers} />
            </ol>
          ) : (
            <NextStep candidate={candidate} active={active} hasHistory={others.length > 0}>
              <ScheduleActions candidate={candidate} onSchedule={onSchedule} />
            </NextStep>
          )}
          {featured && active && (
            <ScheduleActions candidate={candidate} onSchedule={onSchedule} quiet />
          )}
        </section>
      )}
      {others.length > 0 && (
        <section className={styles.railSection} aria-labelledby="lead-other-meetings">
          <h2 id="lead-other-meetings">
            {featured ? copyPt.leadOtherMeetings : copyPt.leadPastMeetings}{" "}
            <span>{others.length}</span>
          </h2>
          <ol className={styles.history}>
            {others.map((visit) => (
              <VisitRow key={visit.id} visit={visit} candidate={candidate} {...handlers} />
            ))}
          </ol>
        </section>
      )}
      <VisitDialogs {...{ candidate, placement, setPlacement, action, setAction }} />
    </>
  );
}

function NextStep({
  candidate,
  active,
  hasHistory,
  children,
}: {
  candidate: Candidate;
  active: boolean;
  hasHistory: boolean;
  children: ReactJSX.Element;
}): ReactJSX.Element {
  const placementFirst = candidate.englishExperience === "SOME" && !candidate.stageId;
  let title = copyPt.noSchedule2;
  let description = copyPt.thisLeadHasNoRegisteredSchedules;
  if (active) {
    title = hasHistory ? copyPt.leadNoMeetingScheduled : copyPt.theFirstDateStartsHere;
    if (placementFirst) description = copyPt.schedulePlacementTestDefineStageOrGetKnowSchool;
    else
      description = hasHistory
        ? copyPt.leadScheduleAnotherIfNeeded
        : copyPt.scheduleTrialGetKnowSchoolMeetingsWillAppearHere;
  }
  return (
    <div className={styles.nextStep}>
      <CalendarDays aria-hidden="true" />
      <div>
        <h3>{title}</h3>
        <p>{description}</p>
      </div>
      {active && children}
    </div>
  );
}

function ScheduleActions({
  candidate,
  onSchedule,
  quiet = false,
}: {
  candidate: Candidate;
  onSchedule: (kind: ScheduleKind) => void;
  quiet?: boolean;
}): ReactJSX.Element {
  const placements = candidate.visits.filter((visit) => visit.kind === "PLACEMENT");
  const placementOpen = placements.some((visit) => visit.status === "SCHEDULED");
  const offerPlacement = candidate.englishExperience === "SOME" && !placementOpen;
  // The placement test defines the stage, so it leads while the stage is still unknown.
  const placementLeads = offerPlacement && !candidate.stageId;
  const variant = (leads: boolean): "primary" | "secondary" | "ghost" => {
    if (quiet) return "ghost";
    return leads ? "primary" : "secondary";
  };
  const size = quiet ? "sm" : "compact-responsive";
  const buttons = [
    offerPlacement && (
      <Button
        key="placement"
        variant={variant(placementLeads)}
        size={size}
        onClick={() => onSchedule("placement")}
      >
        <CalendarPlus />
        {placements.length > 0 ? copyPt.newPlacementTest : copyPt.schedulePlacementTest}
      </Button>
    ),
    <Button
      key="trial"
      variant={variant(!placementLeads)}
      size={size}
      onClick={() => onSchedule("trial")}
    >
      <CalendarPlus />
      {copyPt.scheduleTrial}
    </Button>,
  ];
  return (
    <div
      className={styles.scheduleActions}
      data-quiet={quiet || undefined}
      role="group"
      aria-label={copyPt.leadScheduleAnother}
    >
      {placementLeads ? buttons : buttons.toReversed()}
    </div>
  );
}

function VisitDialogs({
  candidate,
  placement,
  setPlacement,
  action,
  setAction,
}: {
  candidate: Candidate;
  placement: { id: string; upload: boolean } | null;
  setPlacement: (placement: { id: string; upload: boolean } | null) => void;
  action: VisitAction | null;
  setAction: (action: VisitAction | null) => void;
}): ReactJSX.Element {
  return (
    <>
      {placement && (
        <PlacementVisitDialog
          candidateId={candidate.id}
          visitId={placement.id}
          initialUpload={placement.upload}
          onClose={() => setPlacement(null)}
        />
      )}
      {action?.kind === "reschedule" && (
        <VisitDialog
          candidate={candidate}
          previousVisitId={action.visit.id}
          onClose={() => setAction(null)}
        />
      )}
      {action && action.kind !== "reschedule" && (
        <OutcomeDialog
          visit={action.visit}
          cancel={action.kind === "cancel"}
          onClose={() => setAction(null)}
        />
      )}
    </>
  );
}

function canUploadTest(visit: Visit, candidate: Candidate): boolean {
  return (
    candidate.status === "WAITING" &&
    !visit.assessment &&
    !["CANCELLED", "ABSENT"].includes(visit.status) &&
    placementHasStarted(visit)
  );
}

function CandidateVisitItem({
  visit,
  candidate,
  featured = false,
  onAction,
  onPlacement,
}: {
  visit: Visit;
  candidate: Candidate;
  featured?: boolean;
  onAction: (action: VisitAction) => void;
  onPlacement: (placement: { id: string; upload: boolean }) => void;
}): ReactJSX.Element {
  const canUpload = canUploadTest(visit, candidate);
  return (
    <li
      className={styles.event}
      data-featured={featured || undefined}
      data-inactive={visit.status === "CANCELLED" || undefined}
    >
      <EventMain visit={visit} candidate={candidate} onAction={onAction} />
      {visit.needsReschedule && (
        <ToastAlert variant="warning">
          {copyPt.theMeetingChangedOrWasLeftWithoutATeacher}
        </ToastAlert>
      )}
      {visit.notes && <p className={styles.eventNotes}>{visit.notes}</p>}
      {visit.cancellationReason && <p className={styles.eventNotes}>{visit.cancellationReason}</p>}
      <EventFooter
        visit={visit}
        candidate={candidate}
        canUpload={canUpload}
        emphasis={featured ? "primary" : "default"}
        onAction={onAction}
        onPlacement={onPlacement}
      />
    </li>
  );
}

/** A compact line for every meeting other than the next one: rare, but it keeps its actions. */
function VisitRow({
  visit,
  candidate,
  onAction,
  onPlacement,
}: {
  visit: Visit;
  candidate: Candidate;
  onAction: (action: VisitAction) => void;
  onPlacement: (placement: { id: string; upload: boolean }) => void;
}): ReactJSX.Element {
  const isPlacement = visit.kind === "PLACEMENT";
  const status = isPlacement
    ? placementStatus(visit)
    : { label: visitLabels[visit.status], variant: variants[visit.status] };
  const canUpload = canUploadTest(visit, candidate);
  return (
    <li className={styles.historyRow} data-inactive={visit.status === "CANCELLED" || undefined}>
      <time dateTime={dateOnly(visit.date)} aria-label={dateLabel(visit.date)}>
        {new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", timeZone: "UTC" })
          .format(visit.date)
          .replace(".", "")
          .replace(" de ", " ")}
      </time>
      <div className={styles.historyBody}>
        <p>{isPlacement ? copyPt.placementTest : copyPt.trialLesson}</p>
        <span>
          {visit.startTime}–{visit.endTime} · {visit.teacherName ?? copyPt.teacherTbd}
        </span>
      </div>
      <Badge variant={status.variant}>{status.label}</Badge>
      {visit.needsReschedule && (
        <p className={styles.historyWarning}>{copyPt.theMeetingChangedOrWasLeftWithoutATeacher}</p>
      )}
      <div className={styles.historyActions}>
        <EventFooterAction
          {...{ visit, candidate, canUpload, onAction, onPlacement }}
          emphasis="quiet"
        />
        {!isPlacement && visit.status !== "CANCELLED" && (
          <VisitMenu
            visit={visit}
            canReschedule={candidate.status === "WAITING"}
            onAction={onAction}
          />
        )}
      </div>
    </li>
  );
}

function EventMain({
  visit,
  candidate,
  onAction,
}: {
  visit: Visit;
  candidate: Candidate;
  onAction: (action: VisitAction) => void;
}): ReactJSX.Element {
  const isPlacement = visit.kind === "PLACEMENT";
  const status = isPlacement
    ? placementStatus(visit)
    : { label: visitLabels[visit.status], variant: variants[visit.status] };
  return (
    <div className={styles.eventMain}>
      <EventDate visit={visit} />
      <EventContent visit={visit} isPlacement={isPlacement} status={status} />
      {!isPlacement && visit.status !== "CANCELLED" && (
        <VisitMenu
          visit={visit}
          canReschedule={candidate.status === "WAITING"}
          onAction={onAction}
        />
      )}
    </div>
  );
}

function EventContent({
  visit,
  isPlacement,
  status,
}: {
  visit: Visit;
  isPlacement: boolean;
  status: ReturnType<typeof placementStatus>;
}): ReactJSX.Element {
  return (
    <div className={styles.eventContent}>
      <div className={styles.eventHeading}>
        <h3>{isPlacement ? copyPt.placementTest : copyPt.trialLesson}</h3>
        <Badge variant={status.variant}>{status.label}</Badge>
      </div>
      <div className={styles.eventMeta}>
        <span>
          <Clock3 aria-hidden="true" />
          {visit.startTime}–{visit.endTime}
        </span>
        <span>
          {visit.format === "ONLINE" ? <Video aria-hidden="true" /> : <MapPin aria-hidden="true" />}
          {visit.format === "ONLINE" ? copyPt.online : copyPt.inPerson}
        </span>
      </div>
      <p className={styles.teacher}>
        <UserRound aria-hidden="true" />
        {visit.teacherName ?? copyPt.teacherTbd}
      </p>
      {!isPlacement && (
        <p className={styles.eventDetail}>
          {visit.kind === "TRIAL"
            ? (visit.class?.portalClassName ?? copyPt.inClass)
            : copyPt.individualMeeting}
          {visit.previousVisitId && " · Remarcada"}
        </p>
      )}
    </div>
  );
}

type Emphasis = "primary" | "default" | "quiet";
const placementVariants = { primary: "primary", default: "secondary", quiet: "ghost" } as const;

function EventFooter({
  visit,
  candidate,
  canUpload,
  emphasis,
  onAction,
  onPlacement,
}: {
  visit: Visit;
  candidate: Candidate;
  canUpload: boolean;
  emphasis: Emphasis;
  onAction: (action: VisitAction) => void;
  onPlacement: (placement: { id: string; upload: boolean }) => void;
}): ReactJSX.Element {
  return (
    <div className={styles.eventFooter}>
      <EventNextStep visit={visit} />
      <EventFooterAction {...{ visit, candidate, canUpload, emphasis, onAction, onPlacement }} />
    </div>
  );
}

function EventFooterAction({
  visit,
  candidate,
  canUpload,
  emphasis,
  onAction,
  onPlacement,
}: {
  visit: Visit;
  candidate: Candidate;
  canUpload: boolean;
  emphasis: Emphasis;
  onAction: (action: VisitAction) => void;
  onPlacement: (placement: { id: string; upload: boolean }) => void;
}): ReactJSX.Element | null {
  const size = emphasis === "quiet" ? "sm" : "compact-responsive";
  if (visit.kind === "PLACEMENT")
    return (
      <Button
        variant={placementVariants[emphasis]}
        size={size}
        onClick={() => onPlacement({ id: visit.id, upload: canUpload })}
      >
        {canUpload ? <FileUp /> : <ArrowUpRight />}
        {placementActionLabel({ visit, status: candidate.status, canUpload })}
      </Button>
    );
  if (visit.status === "CANCELLED") return null;
  const pendingRecord = visit.status === "SCHEDULED" && emphasis === "primary";
  return (
    <Button
      variant={pendingRecord ? "primary" : "ghost"}
      size={size}
      onClick={() => onAction({ kind: "outcome", visit })}
    >
      {visit.status === "SCHEDULED" ? copyPt.registerAttendance : copyPt.viewLog}
      <ArrowUpRight />
    </Button>
  );
}

function placementActionLabel({
  visit,
  status,
  canUpload,
}: {
  visit: Visit;
  status: Candidate["status"];
  canUpload: boolean;
}): string {
  if (canUpload) return copyPt.attachTest;
  if (visit.assessment?.stageId) return copyPt.viewResult;
  if (visit.assessment && status !== "ARCHIVED") return copyPt.fixTest;
  return copyPt.openAppointment;
}

function EventNextStep({ visit }: { visit: Visit }): ReactJSX.Element {
  if (visit.status === "CANCELLED") return <p>{copyPt.scheduleIsClosed}</p>;
  if (visit.status === "ABSENT") return <p>{copyPt.theLeadDidnTShowUp}</p>;
  if (visit.kind !== "PLACEMENT")
    return (
      <p>
        {visit.status === "ATTENDED"
          ? copyPt.apparitionRecorded
          : copyPt.registerYourParticipationAfterTheMeeting}
      </p>
    );
  if (visit.assessment?.stage)
    return (
      <p>
        <FileCheck2 aria-hidden="true" />
        {visit.assessment.stage.name}
      </p>
    );
  return (
    <p>
      {visit.assessment
        ? copyPt.testAttachedStageIsMissing
        : copyPt.theTestAndTheCorrectionDefineTheStage}
    </p>
  );
}

function EventDate({ visit }: { visit: Visit }): ReactJSX.Element {
  return (
    <time
      className={styles.eventDate}
      dateTime={dateOnly(visit.date)}
      aria-label={dateLabel(visit.date)}
    >
      <span>
        {new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" })
          .format(visit.date)
          .replace(".", "")}
      </span>
      <strong>{String(visit.date.getUTCDate()).padStart(2, "0")}</strong>
      <span>
        {new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" })
          .format(visit.date)
          .replace(".", "")}
      </span>
    </time>
  );
}

function VisitMenu({
  visit,
  canReschedule,
  onAction,
}: {
  visit: Visit;
  canReschedule: boolean;
  onAction: (action: VisitAction) => void;
}): ReactJSX.Element {
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-compact-responsive"
            aria-label={formatMessage(
              copyPt.formatActionsForTheLessonOnAt,
              dateLabel(visit.date),
              visit.startTime,
            )}
          />
        }
      >
        <MoreHorizontal />
      </PopoverTrigger>
      <PopoverContent align="end">
        <div className="grid gap-1">
          {canReschedule && visit.status === "SCHEDULED" && (
            <PopoverClose
              render={<Button variant="ghost" size="sm" />}
              onClick={() => onAction({ kind: "reschedule", visit })}
            >
              {copyPt.reschedule}
            </PopoverClose>
          )}
          <PopoverClose
            render={<Button variant="destructive-ghost" size="sm" />}
            onClick={() => onAction({ kind: "cancel", visit })}
          >
            {copyPt.cancelLesson}
          </PopoverClose>
        </div>
      </PopoverContent>
    </Popover>
  );
}
