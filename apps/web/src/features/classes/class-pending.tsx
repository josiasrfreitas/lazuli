"use client";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CircleCheck,
  ClipboardList,
  GraduationCap,
  MessageSquareText,
} from "lucide-react";
import { Button, InlineSkeleton } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { trpc, type QueryResult } from "~/lib/trpc";
import { OCCURRENCE_STATUS } from "~/features/pedagogical-follow-up/shared";
import { studentFollowUpHref } from "~/features/pedagogical-follow-up/student-navigation";
import type { ClassProgressQuery } from "./class-stage-progress";
import styles from "./class-page.module.css";

type PendingProps = {
  classId: string;
  progress: ClassProgressQuery;
  needsTeacher: boolean;
  onAssign: () => void;
  onReviewLessons: (lessonId?: string) => void;
};
export function ClassPending({
  classId,
  progress,
  needsTeacher,
  onAssign,
  onReviewLessons,
}: PendingProps): ReactElement {
  const [history, setHistory] = useState(false);
  const occurrences = trpc.occurrences.pendingForClass.useQuery({ classId });
  const overdue = progress.data?.pendingCount ?? 0;
  const count = overdue + Number(needsTeacher) + (occurrences.data?.length ?? 0);
  const ready = progress.isSuccess && occurrences.isSuccess;
  return (
    <section className={styles.pending} aria-labelledby="class-pending">
      <PendingHeader
        history={history}
        ready={ready}
        count={count}
        onToggle={() => setHistory(!history)}
      />
      <div
        className={styles.pendingList}
        role="region"
        aria-label={history ? copyPt.recentIncidents : copyPt.toDoList}
        tabIndex={0}
      >
        {history ? (
          <RecentReports classId={classId} />
        ) : (
          <PendingItems
            needsTeacher={needsTeacher}
            onAssign={onAssign}
            onReviewLessons={onReviewLessons}
            progress={progress}
            occurrences={occurrences}
            count={count}
            ready={ready}
          />
        )}
      </div>
    </section>
  );
}

function PendingHeader({
  history,
  ready,
  count,
  onToggle,
}: {
  history: boolean;
  ready: boolean;
  count: number;
  onToggle: () => void;
}): ReactElement {
  return (
    <header className={styles.pendingHeading}>
      <h2 id="class-pending" className={styles.panelTitle}>
        {history ? copyPt.recentIncidents : copyPt.pendingItems}
      </h2>
      <div className="flex items-center gap-2">
        {!history && ready && <span className="text-caption text-muted-foreground">{count}</span>}
        <Button size="inline" variant="link" onClick={onToggle}>
          {history ? copyPt.seeToDos : copyPt.viewHistory}
        </Button>
      </div>
    </header>
  );
}

function RecentReports({ classId }: { classId: string }): ReactElement {
  const query = trpc.occurrences.recentForClass.useQuery({ classId });
  if (query.isPending)
    return <InlineSkeleton className="h-6 w-40" aria-label={copyPt.loadingIncidents} />;
  if (query.isError)
    return (
      <p>
        {copyPt.failedToLoadIncidents}{" "}
        <Button variant="link" size="inline" onClick={() => void query.refetch()}>
          {copyPt.tryAgain2}
        </Button>
      </p>
    );
  if (query.data.length === 0) return <p>{copyPt.noRecordedIncidents}</p>;
  return (
    <>
      {query.data.map((row) => (
        <article key={row.id} className="grid gap-1 border-b border-border pb-3">
          <p className="text-caption text-muted-foreground">
            {row.student.fullName} · {OCCURRENCE_STATUS[row.status]}
          </p>
          <Link
            className="font-semibold text-interactive hover:underline"
            href={studentFollowUpHref(row.student.id, { kind: "occurrence", id: row.id })}
          >
            {row.title}
          </Link>
          <p>{row.account}</p>
          {row.initialResponse && (
            <p>
              <strong>{copyPt.immediateAction}</strong> · {row.initialResponse}
            </p>
          )}
        </article>
      ))}
    </>
  );
}

type Queries = {
  progress: ClassProgressQuery;
  occurrences: QueryResult<RouterOutputs["occurrences"]["pendingForClass"]>;
};
function LoadFeedback({ progress, occurrences }: Queries): ReactElement {
  return (
    <>
      {(progress.isPending || occurrences.isPending) && <InlineSkeleton className="h-5 w-40" />}
      {progress.isError && (
        <p role="status" className="text-caption text-muted-foreground">
          {copyPt.unableToUpdateLessonRecords}{" "}
          <Button size="inline" variant="link" onClick={() => void progress.refetch()}>
            {copyPt.tryAgain2}
          </Button>
        </p>
      )}
      {occurrences.isError && (
        <p role="status" className="text-caption text-muted-foreground">
          {copyPt.couldNotLoadIncidents}{" "}
          <Button size="inline" variant="link" onClick={() => void occurrences.refetch()}>
            {copyPt.tryAgain2}
          </Button>
        </p>
      )}
    </>
  );
}
function PendingItems({
  needsTeacher,
  onAssign,
  onReviewLessons,
  progress,
  occurrences,
  count,
  ready,
}: Omit<PendingProps, "classId"> & Queries & { count: number; ready: boolean }): ReactElement {
  const overdue = progress.data?.pendingCount ?? 0;
  const oldestPending = progress.data?.rows.findLast((lesson) => lesson.state === "PENDING");
  return (
    <>
      {needsTeacher && (
        <button className={styles.task} type="button" onClick={onAssign}>
          <GraduationCap aria-hidden="true" className="text-warning" />{" "}
          {copyPt.defineResponsibleTeacher} <ArrowRight aria-hidden="true" />
        </button>
      )}
      {overdue > 0 && (
        <button
          className={styles.task}
          type="button"
          onClick={() => onReviewLessons(oldestPending?.id)}
        >
          <ClipboardList aria-hidden="true" className="text-destructive" />
          <span>
            <strong>
              {overdue}{" "}
              {overdue === 1
                ? copyPt.lessonWithoutRegistration
                : copyPt.lessonsWithoutRegistration2}
            </strong>
            <small>{copyPt.forAtLeast3Days}</small>
          </span>
          <ArrowRight aria-hidden="true" />
        </button>
      )}
      {occurrences.data?.map((row) => (
        <Link
          key={row.id}
          className={styles.task}
          href={studentFollowUpHref(row.student.id, { kind: "occurrence", id: row.id })}
        >
          <MessageSquareText aria-hidden="true" className="text-occurrence-foreground" />
          <span>
            <small>
              {copyPt.incidentWithSeparator} {OCCURRENCE_STATUS[row.status]}
            </small>
            <strong>{row.title}</strong>
            <small>{row.student.fullName}</small>
          </span>
          <ArrowRight aria-hidden="true" />
        </Link>
      ))}
      <LoadFeedback progress={progress} occurrences={occurrences} />
      {ready && count === 0 && (
        <p className={styles.clear}>
          <CircleCheck aria-hidden="true" className="text-success" /> {copyPt.noToDoInTheClass}
        </p>
      )}
    </>
  );
}
