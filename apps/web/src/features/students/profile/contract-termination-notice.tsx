import copyPt from "../../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import Link from "next/link";
import { FileX2 } from "lucide-react";
import { Alert, AlertContent, AlertDescription, AlertIcon, AlertTitle, Button } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { formatDateOnlyBR } from "~/lib/format";

type Termination = RouterOutputs["finance"]["studentSummary"]["latestTermination"];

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
              {termination.kind === "PAUSE"
                ? copyPt.terminationNoticePause
                : copyPt.contractTerminated}{" "}
              {formatDateOnlyBR(termination.date)}
            </AlertTitle>
            <AlertDescription>{noticeText(termination, studentId !== undefined)}</AlertDescription>
          </div>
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

function noticeText(termination: NonNullable<Termination>, academic: boolean): string {
  if (academic) return copyPt.theAcademicHistoryHasBeenPreservedSeeCorrectFinancial;
  return termination.hasSettlement
    ? copyPt.terminationNoticeSettlement
    : copyPt.terminationNoticeNoSettlement;
}
