"use client";
import { useState, type ReactElement } from "react";
import dynamic from "next/dynamic";
import { Button, InlineSkeleton } from "@lazuli/ui";
import copyPt from "../../i18n/pt";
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

/**
 * The one way into renewing a contract and choosing the next class, wherever the student shows up.
 * It is named after what is missing: the contract, or only the class when the contract covers it.
 */
export function ContinuityAction({
  studentId,
  progressId,
  requestedContractId,
  onClose,
  contractOnly = false,
  variant = "secondary",
}: {
  studentId: string;
  /** The stage under way it is about, when the student has more than one. */
  progressId?: string | undefined;
  /** Opens at once on this contract, for a link that already chose it. */
  requestedContractId?: string | undefined;
  onClose?: () => void;
  /** Shown only while the contract is what is missing, where the class is decided elsewhere. */
  contractOnly?: boolean;
  variant?: "primary" | "secondary";
}): ReactElement | null {
  const { data, isError } = trpc.continuity.read.useQuery({ studentId });
  const [opened, setOpened] = useState(false);
  const step = data ? stepOf(data, progressId) : null;
  const label = step && LABELS[step];
  if (contractOnly && !opened && step !== "RENEW" && step !== "REGISTER") return null;
  return (
    <>
      <Button
        size="sm"
        variant={variant}
        disabled={!data && !isError}
        onClick={() => setOpened(true)}
      >
        <ActionLabel label={label ?? (isError ? copyPt.ledgerRenewEnrollment : null)} />
      </Button>
      {(opened || requestedContractId) && (
        <ContinuityDialog
          studentId={studentId}
          progressId={progressId}
          contractId={requestedContractId}
          title={label ?? copyPt.ledgerRenewEnrollment}
          onClose={() => {
            setOpened(false);
            onClose?.();
          }}
        />
      )}
    </>
  );
}
