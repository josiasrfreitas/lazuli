"use client";
import Link from "next/link";
import type { ReactElement } from "react";
import { GraduationCap } from "lucide-react";
import { Button, InlineSkeleton, cn, useArrival } from "@lazuli/ui";
import { useTeacherRecordAccess } from "~/features/teachers/teacher-record-access";
import { formatDateOnlyBR } from "~/lib/format";
import { formatMessage } from "../../../../i18n/format-message";
import copyPt from "../../../../i18n/pt";
import type { StudentEnrollment } from "../logic";
import { currentProgress, scheduleText } from "./stage-model";
import styles from "./pedagogy.module.css";

type Props = { enrollment: StudentEnrollment; today: string; studentId: string };

/**
 * Stage, teacher, days and time. The class code only sums up these, so it never appears beside
 * them: the schedule itself is the link to the class.
 */
export function EnrollmentLine(props: Props): ReactElement {
  return (
    <article className={styles.enrollment} aria-label={copyPt.effectiveEnrollment}>
      <GraduationCap aria-hidden="true" />
      <EnrollmentText {...props} />
      <Button
        size="sm"
        variant="ghost"
        nativeButton={false}
        render={<Link href={planHref(props)} />}
      >
        {copyPt.viewStagePlan}
      </Button>
    </article>
  );
}

export function EnrollmentLineLoading(): ReactElement {
  return (
    <article className={styles.enrollment} aria-label={copyPt.loadingEnrollment} aria-busy="true">
      <GraduationCap aria-hidden="true" />
      <p>
        <span className={styles.stageName}>
          <InlineSkeleton className="w-64 max-w-full" />
        </span>
        <small>
          <InlineSkeleton className="w-72 max-w-full" />
        </small>
      </p>
      <Button size="sm" variant="ghost" disabled>
        {copyPt.viewStagePlan}
      </Button>
    </article>
  );
}

function EnrollmentText({ enrollment, today, studentId }: Props): ReactElement {
  const arrival = useArrival(true);
  const back = encodeURIComponent(`/alunos/${studentId}?secao=pedagogico`);
  const stage = currentProgress(enrollment.progress, today);
  const { teacher, scheduleType, format } = enrollment.class;
  const details = [
    format === "ONLINE" ? copyPt.online : null,
    formatMessage(copyPt.formatEnrolledSince, formatDateOnlyBR(enrollment.entryDate)),
    enrollment.exitDate &&
      formatMessage(copyPt.formatEnrolledUntil, formatDateOnlyBR(enrollment.exitDate)),
  ].filter(Boolean);
  return (
    <p className={cn(arrival)}>
      <span className={styles.stageName}>
        <strong>{stage?.stage ?? copyPt.uninformedStage}</strong>
        {teacher && <Teacher teacher={teacher} back={back} />}
      </span>
      <small>
        {scheduleType === "PERSONALIZED" && `${copyPt.individualLessonPpt} · `}
        <Link href={`/turmas/${enrollment.class.id}?voltar=${back}`}>
          {scheduleText(enrollment.class.schedule) || copyPt.viewClass}
        </Link>{" "}
        · {details.join(" · ")}
      </small>
    </p>
  );
}

function Teacher({
  teacher,
  back,
}: {
  teacher: { id: string; name: string };
  back: string;
}): ReactElement {
  const opens = useTeacherRecordAccess();
  const [before] = formatMessage(copyPt.formatStageWith, "|").split("|");
  return (
    <>
      {" "}
      {before}
      {opens ? (
        <Link href={`/professores/${teacher.id}?voltar=${back}`}>{teacher.name}</Link>
      ) : (
        teacher.name
      )}
    </>
  );
}

function planHref({ enrollment, today, studentId }: Props): string {
  if (enrollment.class.scheduleType !== "PERSONALIZED")
    return `/turmas/${enrollment.class.id}?secao=planejamento&voltar=${encodeURIComponent(`/alunos/${studentId}`)}`;
  const progress = currentProgress(enrollment.progress, today);
  return stagePlanHref(studentId, progress?.id);
}

export function stagePlanHref(studentId: string, progressId?: string): string {
  return `/alunos/${studentId}?secao=planejamento${progressId ? `&percurso=${progressId}` : ""}`;
}
