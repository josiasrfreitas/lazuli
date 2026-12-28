"use client";
import { type ReactElement, type ReactNode } from "react";
import { Button, InlineSkeleton, cn, useArrival } from "@lazuli/ui";
import copyPt from "../../i18n/pt";
import { formatMessage } from "../../i18n/format-message";
import { formatBRLFromCents, formatDateOnlyBR } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { ContinuityAction } from "./continuity-action";
import {
  contractSituation,
  openProposal,
  plannedClass,
  scheduledMove,
  targetStageId,
  type Continuity,
  type ContractSituation,
  type Study,
} from "./continuity-model";
import { roomSchedule } from "./class-options";
import { UndoMove } from "./undo-move";
import styles from "./continuity.module.css";

const RECENT_DAYS = 30;
const DAY_MS = 86_400_000;

/** What comes after the class the student is in, and what is still missing for it. */
export function ContinuityCard({
  studentId,
  enrollmentId,
}: {
  studentId: string;
  enrollmentId: string;
}): ReactElement | null {
  const query = trpc.continuity.read.useQuery({ studentId });
  const arrival = useArrival(Boolean(query.data));
  const study = query.data?.studies.find((row) => row.enrollmentId === enrollmentId);
  if (query.data && !study) return null;
  if (query.isError && !query.data)
    return (
      <div className={styles.card}>
        <p className={styles.quiet}>{copyPt.continuityCouldNotLoad}</p>
        <Button variant="link" size="inline" onClick={() => void query.refetch()}>
          {copyPt.tryAgain2}
        </Button>
      </div>
    );
  return <CardBody studentId={studentId} data={query.data} study={study} arrival={arrival} />;
}

function CardBody({
  studentId,
  data,
  study,
  arrival,
}: {
  studentId: string;
  data: Continuity | undefined;
  study: Study | undefined;
  arrival: ReturnType<typeof useArrival>;
}): ReactElement {
  const plan = data && study ? nextPlan(data, study) : null;
  const move = data && study?.move && mayUndo(study.move, data.today) ? study.move : null;
  return (
    <section className={styles.card} aria-label={copyPt.renewalNextRoom} aria-busy={!plan}>
      <PlanText plan={plan} arrival={arrival} />
      <div className={styles.cardActions}>
        {move && <UndoMove studentId={studentId} move={move} />}
        <ContinuityAction studentId={studentId} progressId={study?.progressId} />
      </div>
    </section>
  );
}

function PlanText({
  plan,
  arrival,
}: {
  plan: Plan | null;
  arrival: ReturnType<typeof useArrival>;
}): ReactElement {
  return (
    <div className={styles.cardText}>
      <h4>{copyPt.renewalNextRoom}</h4>
      <p className={cn(styles.cardValue, arrival)}>
        {plan ? plan.title : <InlineSkeleton className="w-40" />}
      </p>
      <p className={cn(styles.meta, arrival)}>
        {plan ? plan.detail : <InlineSkeleton className="w-56" />}
      </p>
      {plan && plan.pending.length > 0 && (
        <ul className={cn(styles.pending, arrival)}>
          {plan.pending.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A change already in effect offers the way back only while it is fresh. */
function mayUndo(move: NonNullable<Study["move"]>, today: string): boolean {
  return (
    move.scheduled || Date.parse(today) - Date.parse(move.effectiveDate) <= RECENT_DAYS * DAY_MS
  );
}

type Plan = { title: ReactNode; detail: string; pending: string[] };

function nextPlan(data: Continuity, study: Study): Plan {
  const scheduled = scheduledMove(study);
  const { room } = plannedClass(study, data.classes);
  const pending = pendingItems(data, { study, room, from: scheduled?.effectiveDate });
  if (scheduled)
    return {
      title: scheduled.stage ?? scheduled.className,
      detail: formatMessage(
        copyPt.formatContinuityFrom,
        room ? roomSchedule(room) : scheduled.className,
        formatDateOnlyBR(scheduled.effectiveDate),
      ),
      pending,
    };
  if (room)
    return {
      title: room.stage ?? room.name,
      detail: formatMessage(
        openProposal(study)?.confirmed
          ? copyPt.formatContinuityAgreed
          : copyPt.formatContinuityProposed,
        roomSchedule(room),
        room.semester,
      ),
      pending,
    };
  return { title: copyPt.tbd, detail: undecidedDetail(study), pending };
}

function undecidedDetail({ move, nextStage, stage }: Study): string {
  const next = nextStage
    ? formatMessage(copyPt.formatContinuityNextStage, nextStage.name)
    : formatMessage(copyPt.formatContinuityLastStage, stage.name);
  if (!move) return next;
  const cameFrom = formatMessage(
    copyPt.formatContinuityCameFrom,
    move.className,
    formatDateOnlyBR(move.effectiveDate),
  );
  return `${cameFrom} ${next}`;
}

type NextStep = {
  study: Study;
  room: Continuity["classes"][number] | null;
  from: string | undefined;
};

function pendingItems(data: Continuity, next: NextStep): string[] {
  if (!data.finance) return [];
  const { overdueCents } = data.finance;
  const overdue =
    overdueCents > 0
      ? formatMessage(copyPt.formatContinuityOverdue, formatBRLFromCents(overdueCents))
      : null;
  return [pendingContract(data, next), pendingBook(data, next), overdue].filter(
    (item) => item !== null,
  );
}

function nextSituation(
  { finance, today }: Continuity,
  { study, room, from }: NextStep,
): ContractSituation {
  return contractSituation(finance?.contracts ?? [], {
    today,
    from: from ?? room?.opensOn ?? today,
    through: room?.semesterEnd ?? study.semesterEnd,
  });
}

function pendingContract(data: Continuity, next: NextStep): string | null {
  const { status, lastEnd } = nextSituation(data, next);
  // Without a next class there is no later date to compare: the end is said either way.
  if (status === "COVERED" && (next.room || next.from || !lastEnd)) return null;
  return lastEnd
    ? formatMessage(copyPt.formatContinuityContractUntil, formatDateOnlyBR(lastEnd))
    : copyPt.noContract;
}

function pendingBook({ ownedStageIds }: Continuity, { study, room }: NextStep): string | null {
  if (!room) return null;
  const stageId = targetStageId(study, { kind: study.proposal?.kind ?? "ADVANCE", room });
  return stageId && !ownedStageIds.includes(stageId) ? copyPt.continuityBookMissing : null;
}
