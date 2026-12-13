"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { ArrowUpRight, ChartNoAxesCombined } from "lucide-react";
import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogPortal,
  DialogTrigger,
} from "@lazuli/ui";
import { StudentAcademicProgress } from "~/features/assessments/student-progress";

type Props = {
  studentId: string;
  studentName: string;
  progressId?: string | undefined;
  triggerLabel?: string;
  triggerValue?: string | undefined;
};

export function StudentAssessmentsDialog({
  studentId,
  studentName,
  progressId,
  triggerLabel = copyPt.seeReviewsAndGrades,
  triggerValue,
}: Props): ReactElement {
  return (
    <Dialog>
      <AssessmentsTrigger
        triggerLabel={triggerLabel}
        triggerValue={triggerValue}
        studentName={studentName}
      />
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent className="md:max-w-5xl" data-student-dialog-motion>
          <StudentAcademicProgress
            studentId={studentId}
            studentName={studentName}
            initialProgressId={progressId}
          />
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function AssessmentsTrigger({
  triggerLabel,
  triggerValue,
  studentName,
}: Pick<Props, "triggerLabel" | "triggerValue" | "studentName">): ReactElement {
  return (
    <DialogTrigger
      render={
        triggerValue === undefined ? (
          <Button
            variant="link"
            size="inline"
            className="[--interactive:var(--brand-link)] [--interactive-hover:var(--brand-link-hover)] [--interactive-active:var(--brand-link-active)]"
            aria-label={formatMessage(copyPt.formatOf3, triggerLabel, studentName)}
          />
        ) : (
          <button
            type="button"
            className="inline-flex min-h-8 cursor-pointer items-center justify-end gap-1 rounded-sm font-numeric tabular-nums text-foreground transition-colors hover:text-interactive focus-visible:outline-none focus-visible:shadow-focus"
            aria-label={formatMessage(copyPt.formatOf3, triggerLabel, studentName)}
            title={triggerLabel}
          />
        )
      }
    >
      {triggerValue === undefined ? (
        <>
          <ChartNoAxesCombined aria-hidden="true" />
          {triggerLabel}
        </>
      ) : (
        <>
          {triggerValue}
          <ArrowUpRight aria-hidden="true" className="size-3.5 text-muted-foreground" />
        </>
      )}
    </DialogTrigger>
  );
}
