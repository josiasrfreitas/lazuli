"use client";
import { useState, type ReactElement } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Button, InlineSkeleton } from "@lazuli/ui";
import copyPt from "../../i18n/pt";
import { financeLink } from "~/features/students/finance-link";
import { trpc } from "~/lib/trpc";
import { continuityStep, type Continuity, type ContinuityStep } from "./continuity-model";

const ContinuityDialog = dynamic(() =>
  import("./continuity-dialog").then((module) => module.ContinuityDialog),
);

const LABELS: Record<ContinuityStep, string> = {
  RENEW: copyPt.ledgerRenewEnrollment,
  REGISTER: copyPt.renewalRegisterContract,
  MOVE: copyPt.moveToTheNextClass,
  REVIEW: copyPt.continuityReview,
};

function stepOf(data: Continuity, progressId: string | undefined): ContinuityStep {
  const study = data.studies.find((row) => row.progressId === progressId) ?? data.studies[0];
  return continuityStep(data, study);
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

/**
 * The way into what is missing for what comes next, wherever the student shows up, and named
 * after it: the enrollment to renew, the contract to register or only the next class.
 */
export function ContinuityAction({
  studentId,
  progressId,
  back,
  contractOnly = false,
}: {
  studentId: string;
  /** The stage under way it is about, when the student has more than one. */
  progressId?: string | undefined;
  /** Where the renewal goes back to, when it is not the student's own page. */
  back?: string | undefined;
  /** Shown only while the contract is what is missing, where the class is decided elsewhere. */
  contractOnly?: boolean;
}): ReactElement | null {
  const { data, isError } = trpc.continuity.read.useQuery({ studentId });
  const [opened, setOpened] = useState(false);
  const step = data ? stepOf(data, progressId) : null;
  const label = step && LABELS[step];
  if (contractOnly && !opened && step !== "RENEW" && step !== "REGISTER") return null;
  const contracts = (step === "RENEW" && data?.finance?.contracts) || [];
  const renewed = (contracts.find(({ renewable }) => renewable) ?? contracts.at(0))?.id;
  if (renewed && !opened)
    return <RenewLink back={back} contractId={renewed} studentId={studentId} />;
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        disabled={!data && !isError}
        onClick={() => setOpened(true)}
      >
        <ActionLabel label={label ?? (isError ? copyPt.ledgerRenewEnrollment : null)} />
      </Button>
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
