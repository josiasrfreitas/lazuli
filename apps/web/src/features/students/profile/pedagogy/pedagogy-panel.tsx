"use client";
import { useRef, type ReactElement, type ReactNode } from "react";
import type { StudentHealthIndicator } from "@lazuli/domain";
import { CardFailed, CardFrame, CardNote } from "~/features/analytics/card-frame";
import cards from "~/features/analytics/cards.module.css";
import {
  FollowUpPanel,
  useFollowUpOpening,
} from "~/features/pedagogical-follow-up/follow-up-panel";
import { trpc } from "~/lib/trpc";
import copyPt from "../../../../i18n/pt";
import { AttendanceHistoryDialog } from "../attendance-history-dialog";
import type { StudentEnrollment, StudentPedagogy, StudentProfile } from "../logic";
import { StudentAssessmentsDialog } from "../student-assessments-dialog";
import { AttendanceCard, type StageCardsData } from "./attendance-card";
import { recordCard } from "./card-meta";
import { EnrollmentLine, EnrollmentLineLoading, stagePlanHref } from "./enrollment-line";
import { EvolutionCard } from "./evolution-card";
import { GradesCard } from "./grades-card";
import { FooterLoading } from "./pedagogy-loading";
import { ScoreCard } from "./score-card";
import { StageCard, StageCardFrame, type StageStep } from "./stage-card";
import styles from "./pedagogy.module.css";

type Student = { id: string; name: string };

/**
 * The approved panel: enrollment, follow-up folded into one line, the score and the cards of each
 * stage in progress. `pedagogy` is undefined while it loads; every block holds its place meanwhile.
 */
export function PedagogyPanel({
  profile,
  pedagogy,
  followUpPreview,
}: {
  profile: StudentProfile;
  pedagogy: StudentPedagogy | undefined;
  /** A workshop draws its own follow-up in this place. */
  followUpPreview?: ReactNode;
}): ReactElement {
  const student = { id: profile.id, name: profile.contact.fullName };
  const opening = useFollowUpOpening();
  const root = useRef<HTMLDivElement>(null);
  // Asked together with the enrollment, so they share one request and land at once.
  const health = trpc.students.health.useQuery({ id: student.id }, { staleTime: 0 });
  const stages = trpc.students.pedagogyCards.useQuery(
    { id: student.id },
    { retry: false, staleTime: 0 },
  );
  const current = pedagogy?.enrollments.filter((row) => row.current);
  const steps = pedagogy ? stageSteps(pedagogy, student.id) : [];
  return (
    <div ref={root} className={styles.section}>
      {current && pedagogy ? (
        current.map((enrollment) => (
          <EnrollmentLine
            key={enrollment.id}
            enrollment={enrollment}
            today={pedagogy.today}
            studentId={student.id}
          />
        ))
      ) : (
        <EnrollmentLineLoading />
      )}
      {followUpPreview ?? <FollowUpPanel student={student} canRecord opening={opening} />}
      <div className={cards.board}>
        <div className={cards.grid}>
          <div className={cards.slot} data-span="2">
            <ScoreCard
              health={health.data}
              recovered={stages.data?.stages.some(hasRecovery) ?? false}
              failed={health.isError}
              retry={() => void health.refetch()}
              onInspect={(key) => {
                if (isRecordIndicator(key)) opening.setOpen(true);
                reveal(root.current, key);
              }}
            />
          </div>
          {stageSlots(current, stages.data?.stages).map(({ enrollment, stage, missing }, slot) =>
            missing && enrollment ? (
              <NoStage key={slot} student={student} enrollment={enrollment} />
            ) : (
              <StageSlots
                key={slot}
                {...{ student, enrollment, stage, steps }}
                id={String(slot)}
                retry={stages.isError && !stages.data ? () => void stages.refetch() : undefined}
              />
            ),
          )}
        </div>
      </div>
    </div>
  );
}

type StageSlot = {
  enrollment?: StudentEnrollment | undefined;
  stage?: StageCardsData | undefined;
  /** The enrollment has no stage under way, so there is nothing to draw. */
  missing?: boolean;
};

/** One group of cards per stage in progress; one, empty, until the reads say how many. */
function stageSlots(
  enrollments: StudentEnrollment[] | undefined,
  stages: StageCardsData[] | undefined,
): StageSlot[] {
  if (!enrollments) return [{}];
  return enrollments.flatMap((enrollment): StageSlot[] => {
    if (!stages) return [{ enrollment }];
    const own = stages.filter((stage) => stage.enrollmentId === enrollment.id);
    return own.length > 0
      ? own.map((stage) => ({ enrollment, stage }))
      : [{ enrollment, missing: true }];
  });
}

function stageSteps(pedagogy: StudentPedagogy, studentId: string): StageStep[] {
  return pedagogy.enrollments.flatMap((enrollment) =>
    enrollment.progress.map((progress) => ({
      ...progress,
      planHref:
        enrollment.class.scheduleType === "PERSONALIZED"
          ? stagePlanHref(studentId, progress.id)
          : null,
    })),
  );
}

function StageSlots({
  id,
  student,
  enrollment,
  stage,
  steps,
  retry,
}: {
  id: string;
  student: Student;
  enrollment: StudentEnrollment | undefined;
  stage: StageCardsData | undefined;
  steps: StageStep[];
  retry: (() => void) | undefined;
}): ReactElement {
  const failure = retry ? <CardFailed retry={retry} /> : undefined;
  return (
    <>
      <div className={cards.slot} data-card="attendance">
        <AttendanceCard
          {...{ id, stage, failure }}
          footer={
            enrollment ? (
              <AttendanceHistoryDialog
                studentId={student.id}
                studentName={student.name}
                enrollmentId={enrollment.id}
                triggerLabel={copyPt.viewAttendanceHistory}
              />
            ) : (
              <FooterLoading card="attendance" />
            )
          }
        />
      </div>
      <div className={cards.slot} data-card="grades">
        <GradesCard
          {...{ id, stage, failure }}
          footer={
            stage || failure ? (
              <StudentAssessmentsDialog
                studentId={student.id}
                studentName={student.name}
                progressId={stage?.progressId}
                triggerLabel={copyPt.viewStageGrades}
              />
            ) : (
              <FooterLoading card="grades" />
            )
          }
        />
      </div>
      <div className={cards.slot} data-card="evolution">
        <EvolutionCard {...{ id, stage, failure }} />
      </div>
      <div className={cards.slot} data-card="stage">
        {stage && enrollment ? (
          <StageCard {...{ id, stage, enrollment, steps }} />
        ) : (
          <StageCardFrame
            id={id}
            name={null}
            reading={undefined}
            around={undefined}
            failure={failure}
          />
        )}
      </div>
    </>
  );
}

/** An enrollment without a stage under way: the histories stay one click away. */
function NoStage({
  student,
  enrollment,
}: {
  student: Student;
  enrollment: StudentEnrollment;
}): ReactElement {
  return (
    <div className={cards.slot} data-span="2" data-card="attendance">
      <CardFrame
        card={recordCard(`none-${enrollment.id}`, {
          title: copyPt.noStageInProgress,
          description: enrollment.class.semester,
        })}
        period={null}
        footer={
          <>
            <AttendanceHistoryDialog
              studentId={student.id}
              studentName={student.name}
              enrollmentId={enrollment.id}
              triggerLabel={copyPt.viewAttendanceHistory}
            />
            <StudentAssessmentsDialog
              studentId={student.id}
              studentName={student.name}
              triggerLabel={copyPt.viewStageGrades}
            />
          </>
        }
      >
        <CardNote>{copyPt.cardsAppearWithAStage}</CardNote>
      </CardFrame>
    </div>
  );
}

function hasRecovery({ grades }: StageCardsData): boolean {
  return grades.competences.some((row) => row.recovery !== null);
}

function isRecordIndicator(key: StudentHealthIndicator): boolean {
  return key === "occurrences" || key === "interventions";
}

/** Takes the person from the score to what explains it, with the focus on its first control. */
function reveal(root: HTMLElement | null, key: StudentHealthIndicator): void {
  const target = root?.querySelector<HTMLElement>(
    isRecordIndicator(key) ? "#acompanhamento button" : `[data-card="${key}"] footer button`,
  );
  target?.focus({ preventScroll: true });
  target?.closest("section")?.scrollIntoView({ block: "center" });
}
