"use client";
import { useState, type ReactElement, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { ArrowRight } from "lucide-react";
import { Button, InlineSkeleton, cn, useArrival } from "@lazuli/ui";
import copyPt from "../../i18n/pt";
import { formatMessage } from "../../i18n/format-message";
import { formatBRLFromCents, formatDateOnlyBR } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { contractSituation, targetStageId, type Continuity, type Study } from "./continuity-model";
import { roomSchedule } from "./class-options";
import { UndoMove } from "./undo-move";
import styles from "./continuity.module.css";

const ContinuityDialog = dynamic(() =>
  import("./continuity-dialog").then((module) => module.ContinuityDialog),
);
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
  const [open, setOpen] = useState(false);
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
  const plan = query.data && study ? nextPlan(query.data, study) : null;
  return (
    <section className={styles.card} aria-label={copyPt.continuityNextClass} aria-busy={!plan}>
      <div className={styles.cardText}>
        <h4>{copyPt.continuityNextClass}</h4>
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
      <div className={styles.cardActions}>
        {study?.move && mayUndo(study.move, query.data!.today) && (
          <UndoMove studentId={studentId} move={study.move} />
        )}
        <Button size="sm" variant="secondary" disabled={!plan} onClick={() => setOpen(true)}>
          {plan?.action ?? copyPt.continuityDecide} <ArrowRight aria-hidden="true" />
        </Button>
      </div>
      {open && study && (
        <ContinuityDialog
          studentId={studentId}
          progressId={study.progressId}
          onClose={() => setOpen(false)}
        />
      )}
    </section>
  );
}

/** A change already in effect offers the way back only while it is fresh. */
function mayUndo(move: NonNullable<Study["move"]>, today: string): boolean {
  return (
    move.scheduled || Date.parse(today) - Date.parse(move.effectiveDate) <= RECENT_DAYS * DAY_MS
  );
}

type Plan = { title: ReactNode; detail: string; pending: string[]; action: string };

function nextPlan(data: Continuity, study: Study): Plan {
  const { move, proposal, nextStage } = study;
  const scheduled = move?.scheduled ? move : null;
  const agreed = proposal && !proposal.declined ? proposal : null;
  const key = scheduled?.classKey ?? agreed?.classKey ?? null;
  const room = data.classes.find((item) => item.key === key) ?? null;
  const pending = pendingItems(data, { study, room, from: scheduled?.effectiveDate });
  const lacksContract = pending.length > 0 && Boolean(data.finance);
  if (scheduled)
    return {
      title: scheduled.stage ?? scheduled.className,
      detail: formatMessage(
        copyPt.formatContinuityFrom,
        room ? roomSchedule(room) : scheduled.className,
        formatDateOnlyBR(scheduled.effectiveDate),
      ),
      pending,
      action: lacksContract ? copyPt.continuityFinish : copyPt.continuityReview,
    };
  if (room)
    return {
      title: room.stage ?? room.name,
      detail: formatMessage(
        agreed?.confirmed ? copyPt.formatContinuityAgreed : copyPt.formatContinuityProposed,
        roomSchedule(room),
        room.semester,
      ),
      pending,
      action: copyPt.continuityFinish,
    };
  return {
    title: copyPt.continuityToDecide,
    detail: nextStage
      ? formatMessage(copyPt.formatContinuityNextStage, nextStage.name)
      : formatMessage(copyPt.formatContinuityLastStage, study.stage.name),
    pending,
    action: copyPt.continuityDecide,
  };
}

function pendingItems(
  data: Continuity,
  {
    study,
    room,
    from,
  }: { study: Study; room: Continuity["classes"][number] | null; from: string | undefined },
): string[] {
  const { finance, today, ownedStageIds } = data;
  if (!finance) return [];
  const start = from ?? room?.opensOn ?? today;
  const situation = contractSituation(finance.contracts, {
    today,
    from: start,
    through: room?.semesterEnd ?? study.semesterEnd,
  });
  const contract = ((): string | null => {
    if (situation.status === "COVERED") return null;
    return situation.lastEnd
      ? formatMessage(copyPt.formatContinuityContractUntil, formatDateOnlyBR(situation.lastEnd))
      : copyPt.continuityNoContract;
  })();
  const stageId = room
    ? targetStageId(study, { kind: study.proposal?.kind ?? "ADVANCE", room })
    : null;
  return [
    contract,
    stageId && !ownedStageIds.includes(stageId) ? copyPt.continuityBookMissing : null,
    finance.overdueCents > 0
      ? formatMessage(copyPt.formatContinuityOverdue, formatBRLFromCents(finance.overdueCents))
      : null,
  ].filter((item) => item !== null);
}
