import copyPt from "../../../i18n/pt";
import { useState, type JSX as ReactJSX } from "react";
import Link from "next/link";
import { FileX2, Undo2 } from "lucide-react";
import { Alert, AlertContent, AlertDescription, AlertIcon, AlertTitle, Button } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { formatDateOnlyBR } from "~/lib/format";
import { UndoTerminationDialog } from "./undo-termination-dialog";

type Termination = RouterOutputs["finance"]["studentSummary"]["latestTermination"];

const NOTICE_TITLES = {
  PAUSE: copyPt.terminationNoticePause,
  COMPLETION: copyPt.terminationNoticeCompletion,
  WITHDRAWAL: copyPt.contractTerminated,
};

export function ContractTerminationNotice({
  termination,
  studentId,
}: {
  termination: Termination | undefined;
  /** Pedagogy offers a route to the financial settlement. */
  studentId?: string;
}): ReactJSX.Element | null {
  if (!termination) return null;
  return (
    <Alert variant={studentId ? "info" : "neutral"} role="note">
      <AlertIcon>
        <FileX2 />
      </AlertIcon>
      <AlertContent>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div>
            <AlertTitle>
              {NOTICE_TITLES[termination.kind]} {formatDateOnlyBR(termination.date)}
            </AlertTitle>
            <AlertDescription>{noticeText(termination, studentId !== undefined)}</AlertDescription>
          </div>
          {!studentId && <UndoTermination termination={termination} />}
          {studentId && (
            <Button
              variant="link"
              size="inline"
              nativeButton={false}
              render={<Link href={`/alunos/${studentId}?secao=financeiro`} />}
            >
              {copyPt.seeFinancial}
            </Button>
          )}
        </div>
      </AlertContent>
    </Alert>
  );
}

const UNDO_LABELS = {
  PAUSE: copyPt.undoPause,
  COMPLETION: copyPt.renewalUndoFinish,
  WITHDRAWAL: copyPt.undoTermination,
};

/** The way back from an ending recorded by mistake, beside what it says. */
function UndoTermination({
  termination,
}: {
  termination: NonNullable<Termination>;
}): ReactJSX.Element {
  const [open, setOpen] = useState(false);
  const { contractId, kind } = termination;
  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <Undo2 aria-hidden="true" />
        {UNDO_LABELS[kind]}
      </Button>
      {open && <UndoTerminationDialog {...{ contractId, kind }} onClose={() => setOpen(false)} />}
    </>
  );
}

function noticeText(termination: NonNullable<Termination>, academic: boolean): string {
  if (academic) return copyPt.theAcademicHistoryHasBeenPreservedSeeCorrectFinancial;
  return termination.hasSettlement
    ? copyPt.terminationNoticeSettlement
    : copyPt.terminationNoticeNoSettlement;
}
