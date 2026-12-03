"use client";

import type { ReactElement } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CircleCheck,
  ClipboardList,
  GraduationCap,
  MessageSquareText,
} from "lucide-react";
import { Button, InlineSkeleton } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { OCCURRENCE_STATUS } from "~/features/pedagogical-follow-up/shared";
import { studentFollowUpHref } from "~/features/pedagogical-follow-up/student-navigation";
import type { ClassProgressQuery } from "./class-stage-progress";
import styles from "./class-page.module.css";

export function ClassPending({
  classId,
  progress,
  needsTeacher,
  onAssign,
  onReviewLessons,
}: {
  classId: string;
  progress: ClassProgressQuery;
  needsTeacher: boolean;
  onAssign: () => void;
  onReviewLessons: (lessonId?: string) => void;
}): ReactElement {
  const occurrences = trpc.occurrences.pendingForClass.useQuery({ classId });
  const overdue = progress.data?.pendingCount ?? 0;
  const oldestPending = progress.data?.rows.findLast((lesson) => lesson.state === "PENDING");
  const count = overdue + Number(needsTeacher) + (occurrences.data?.length ?? 0);
  const ready = progress.isSuccess && occurrences.isSuccess;
  return (
    <section className={styles.pending} aria-labelledby="class-pending">
      <header className={styles.pendingHeading}>
        <h2 id="class-pending" className={styles.panelTitle}>
          Pendências
        </h2>
        {ready && <span>{count}</span>}
      </header>
      <div
        className={styles.pendingList}
        role="region"
        aria-label="Lista de pendências"
        tabIndex={0}
      >
        {needsTeacher && (
          <button className={styles.task} type="button" onClick={onAssign}>
            <GraduationCap aria-hidden="true" className="text-warning" /> Definir docente
            responsável <ArrowRight aria-hidden="true" />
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
        {ready && count === 0 && (
          <p className={styles.clear}>
            <CircleCheck aria-hidden="true" className="text-success" /> Nenhuma pendência na turma.
          </p>
        )}
      </div>
    </section>
  );
}
