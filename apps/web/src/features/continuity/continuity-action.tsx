"use client";
import { useState, type ReactElement } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Button, InlineSkeleton } from "@lazuli/ui";
import copyPt from "../../i18n/pt";
import { financeLink } from "~/features/students/finance-link";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../i18n/format-message";
import { formatDateOnlyBR, pptTeacherLabel } from "~/lib/format";
import {
  continuityStep,
  nextClass,
  sameClass,
  type Continuity,
  type ContinuityStep,
  type Study,
} from "./continuity-model";

const ContinuityDialog = dynamic(() =>
  import("./continuity-dialog").then((module) => module.ContinuityDialog),
);

const LABELS: Record<ContinuityStep, string> = {
  RENEW: copyPt.ledgerRenewEnrollment,
  REGISTER: copyPt.renewalRegisterContract,
  MOVE: copyPt.moveToTheNextClass,
  REVIEW: copyPt.continuityReview,
};

const studyOf = ({ studies }: Continuity, progressId: string | undefined): Study | undefined =>
  studies.find((row) => row.progressId === progressId) ?? studies[0];

/** Where the student goes and from which day, for a button away from the card that tells it. */
export function classLabel(data: Continuity, study: Study | undefined): string {
  const room = nextClass(data, study);
  const review = continuityStep(data, study) === "REVIEW";
  if (!room) return review ? copyPt.continuityReview : copyPt.chooseClass;
  const name =
    room.stage ??
    (room.scheduleType === "PERSONALIZED" ? pptTeacherLabel(room.teacher) : room.name);
  if (review) return formatMessage(copyPt.formatReviewClass, name);
  // A new stage in the same class starts today, whatever day the class opened.
  const now = room.opensOn <= data.today || (study && sameClass(study, room));
  return now
    ? formatMessage(copyPt.formatMoveToClass, name)
    : formatMessage(copyPt.formatMoveToClassOn, name, formatDateOnlyBR(room.opensOn));
}

function ActionLabel({ label }: { label: string | null }): ReactElement {
  return label === null ? <InlineSkeleton className="w-28" /> : <>{label}</>;
}

/** The enrollment is renewed in one place, the sheet of the student's finance page. */
function RenewLink({
  studentId,
  contractId,
  back,
}: {
  studentId: string;
  contractId: string;
  back: string | undefined;
}): ReactElement {
  const href = financeLink(studentId, {
    renovarContrato: contractId,
    ...(back && { voltar: back }),
  });
  return (
    <Button nativeButton={false} render={<Link href={href} />} size="sm" variant="secondary">
      {LABELS.RENEW}
    </Button>
  );
}

type Part = "contract" | "class";
type Step = ReturnType<typeof continuityStep> | null;

function situationOf(
  data: Continuity | undefined,
  progressId: string | undefined,
): { study: Study | undefined; step: Step } {
  if (!data) return { study: undefined, step: null };
  const study = studyOf(data, progressId);
  return { study, step: continuityStep(data, study) };
}
/** What is missing is of the other half, or nothing is. */
function isElsewhere(step: Step, part: Part): boolean {
  const ofContract = step === "RENEW" || step === "REGISTER";
  return !step || ofContract !== (part === "contract");
}
const labelOf = (step: Step): string | null => step && LABELS[step];
function renewedOf(step: Step, data: Continuity | undefined): string | undefined {
  const contracts = (step === "RENEW" && data?.finance?.contracts) || [];
  return (contracts.find(({ renewable }) => renewable) ?? contracts.at(0))?.id;
}

function StepButton({
  part,
  label,
  isError,
  waiting,
  onOpen,
}: {
  part: Part | undefined;
  label: string | null | undefined;
  isError: boolean;
  waiting: boolean;
  onOpen: () => void;
}): ReactElement {
  return (
    <Button
      size="sm"
      variant="secondary"
      {...(part === "class" && { className: "h-auto min-h-8 py-1.5 whitespace-normal" })}
      disabled={waiting && !isError}
      onClick={onOpen}
    >
      <ActionLabel label={label ?? (isError ? copyPt.ledgerRenewEnrollment : null)} />
    </Button>
  );
}

/**
 * The way into what is missing for what comes next, wherever the student shows up, and named
 * after it: the enrollment to renew, the contract to register or only the next class.
 */
export function ContinuityAction({
  studentId,
  progressId,
  back,
  part,
}: {
  studentId: string;
  /** The stage under way it is about, when the student has more than one. */
  progressId?: string | undefined;
  /** Where the renewal goes back to, when it is not the student's own page. */
  back?: string | undefined;
  /** Only one of the two halves, where the contract and the class have their own places. */
  part?: Part;
}): ReactElement | null {
  const { data, isError } = trpc.continuity.read.useQuery({ studentId });
  const [opened, setOpened] = useState(false);
  const { study, step } = situationOf(data, progressId);
  if (part && !opened && isElsewhere(step, part)) return null;
  const label = part === "class" && data ? classLabel(data, study) : labelOf(step);
  const renewed = renewedOf(step, data);
  if (renewed && !opened)
    return <RenewLink back={back} contractId={renewed} studentId={studentId} />;
  return (
    <>
      <StepButton
        isError={isError}
        label={label}
        onOpen={() => setOpened(true)}
        part={part}
        waiting={!data}
      />
      {opened && (
        <ContinuityDialog
          studentId={studentId}
          progressId={progressId}
          title={label ?? copyPt.ledgerRenewEnrollment}
          onClose={() => setOpened(false)}
        />
      )}
    </>
  );
}
