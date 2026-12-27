"use client";
import { useState, type ReactElement } from "react";
import { STUDENT_STATUS_LABELS } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { ContractTerminationDialog } from "./contract-termination-dialog";
import type { StudentProfile } from "./logic";

type Status = StudentProfile["contact"]["status"];
type EndingContracts = {
  start: (contractIds: string[]) => void;
  /** Why the editor is still open although a contract has ended. */
  message: string | null;
  dialog: ReactElement | null;
};

/**
 * Ends the open contracts one by one, as leaving with two of them requires. It only finishes when
 * the student's status really changed; otherwise staff read what is left to do.
 */
export function useEndingContracts({
  profile,
  status,
  onFinished,
}: {
  profile: StudentProfile;
  status: Status;
  onFinished: () => void;
}): EndingContracts {
  const utils = trpc.useUtils();
  const [queue, setQueue] = useState<string[]>([]);
  const [step, setStep] = useState(0);
  const [before, setBefore] = useState(profile.contact.status);
  const [message, setMessage] = useState<string | null>(null);
  const contractId = queue[step];
  const confirm = async (): Promise<void> => {
    try {
      const { contact } = await utils.students.byId.fetch({ id: profile.id }, { staleTime: 0 });
      if (contact.status !== before) onFinished();
      else
        setMessage(
          formatMessage(copyPt.statusFormatNotApplied, STUDENT_STATUS_LABELS[contact.status]),
        );
    } catch {
      setMessage(copyPt.statusNotChecked);
    }
  };
  return {
    start: (contractIds) => {
      setMessage(null);
      setStep(0);
      setBefore(profile.contact.status);
      setQueue(contractIds);
    },
    message,
    dialog: contractId ? (
      <ContractTerminationDialog
        key={contractId}
        contractId={contractId}
        kind={status === "SUSPENDED" ? "PAUSE" : "WITHDRAWAL"}
        step={queue.length > 1 ? { current: step + 1, total: queue.length } : undefined}
        onClose={() => {
          setQueue([]);
          if (step > 0) setMessage(formatMessage(copyPt.statusFormatStopped, step, queue.length));
        }}
        onDone={() => {
          if (step + 1 < queue.length) {
            setStep(step + 1);
            return;
          }
          setQueue([]);
          void confirm();
        }}
      />
    ) : null,
  };
}
