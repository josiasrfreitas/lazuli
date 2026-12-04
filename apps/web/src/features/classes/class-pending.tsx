"use client";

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
        aria-label={history ? "Ocorrências recentes" : "Lista de pendências"}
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
        {history ? "Ocorrências recentes" : "Pendências"}
      </h2>
      <div className="flex items-center gap-2">
        {!history && ready && <span className="text-caption text-muted-foreground">{count}</span>}
        <Button size="inline" variant="link" onClick={onToggle}>
          {history ? "Ver pendências" : "Ver histórico"}
        </Button>
      </div>
    </header>
  );
}

function RecentReports({ classId }: { classId: string }): ReactElement {
  const query = trpc.occurrences.recentForClass.useQuery({ classId });
  if (query.isPending)
    return <InlineSkeleton className="h-6 w-40" aria-label="Carregando ocorrências" />;
  if (query.isError)
    return (
      <p>
        Falha ao carregar as ocorrências.{" "}
        <Button variant="link" size="inline" onClick={() => void query.refetch()}>
          Tentar novamente
        </Button>
      </p>
    );
  if (query.data.length === 0) return <p>Nenhuma ocorrência registrada.</p>;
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
              <strong>Ação imediata</strong> · {row.initialResponse}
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
          Não foi possível atualizar os registros de aula.{" "}
          <Button size="inline" variant="link" onClick={() => void progress.refetch()}>
            Tentar novamente
          </Button>
        </p>
      )}
      {occurrences.isError && (
        <p role="status" className="text-caption text-muted-foreground">
          Não foi possível carregar as ocorrências.{" "}
          <Button size="inline" variant="link" onClick={() => void occurrences.refetch()}>
            Tentar novamente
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
          <GraduationCap aria-hidden="true" className="text-warning" /> Definir docente responsável{" "}
          <ArrowRight aria-hidden="true" />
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
              {overdue} {overdue === 1 ? "aula sem registro" : "aulas sem registro"}
            </strong>
            <small>Há pelo menos 3 dias</small>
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
            <small>Ocorrência · {OCCURRENCE_STATUS[row.status]}</small>
            <strong>{row.title}</strong>
            <small>{row.student.fullName}</small>
          </span>
          <ArrowRight aria-hidden="true" />
        </Link>
      ))}
      <LoadFeedback progress={progress} occurrences={occurrences} />
      {ready && count === 0 && (
        <p className={styles.clear}>
          <CircleCheck aria-hidden="true" className="text-success" /> Nenhuma pendência na turma.
        </p>
      )}
    </>
  );
}
