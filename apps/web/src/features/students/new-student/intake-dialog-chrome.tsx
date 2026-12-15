import copyPt from "../../../i18n/pt";
import type { JSX as ReactJSX, ReactNode } from "react";
import {
  ToastAlert,
  Button,
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  InlineSkeleton,
  Stepper,
} from "@lazuli/ui";
import styles from "./intake-schedule.module.css";
import type { IntakeStep } from "./new-student-dialog";

export const studentDialogClassName = `w-[calc(100%-2rem)] md:w-[calc(100%-2rem)] md:max-w-2xl ${styles.studentDialog}`;
type IntakeHeadingProps = {
  continuing: boolean;
  step: IntakeStep;
  hasClass: boolean;
  hasStudent: boolean;
  hasAddress: boolean;
  hasContract?: boolean;
  compact?: boolean;
  avatar?: ReactNode;
  action?: ReactNode;
  pedagogyControls?: ReactNode;
  onStepChange: (step: IntakeStep) => void;
};

const intakeSteps: readonly IntakeStep[] = [
  "student",
  "address",
  "pedagogy",
  "contract",
  "material",
];

function stepIndex(step: IntakeStep): number {
  return intakeSteps.indexOf(step);
}

export function IntakeDialogHeading({
  continuing,
  step,
  hasClass,
  hasStudent,
  hasAddress,
  hasContract = false,
  compact = false,
  avatar,
  action,
  pedagogyControls,
  onStepChange,
}: IntakeHeadingProps): ReactJSX.Element {
  const description = intakeDialogDescription({ continuing, step });
  return (
    <div
      className={styles.dialogHeading}
      data-wide
      data-compact={compact}
      data-pedagogy={step === "pedagogy"}
    >
      {step !== "pedagogy" && (
        <div className="flex min-w-0 items-center gap-3">
          {avatar && <div className="shrink-0">{avatar}</div>}
          <DialogHeader
            className="min-w-0 flex-1 shrink data-[compact=true]:pr-0"
            data-compact={compact}
          >
            <DialogTitle>{continuing ? copyPt.continueRegister : copyPt.newStudent}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
        </div>
      )}
      {step === "pedagogy" && (
        <div className={styles.pedagogyTitle}>
          <DialogHeader className="pr-0">
            <DialogTitle>{continuing ? copyPt.continueRegister : copyPt.newStudent}</DialogTitle>
            <DialogDescription className="sr-only">
              {copyPt.chooseEntranceSemesterIfPossibleStudentsClass}
            </DialogDescription>
          </DialogHeader>
        </div>
      )}
      {action}
      {step === "pedagogy" && pedagogyControls}
      <Stepper
        steps={[
          { label: copyPt.student, completed: hasStudent },
          { label: copyPt.address, completed: hasAddress },
          { label: copyPt.academics, completed: hasClass },
          { label: copyPt.contract, completed: hasContract, disabled: hasContract },
          { label: copyPt.materials, completed: hasContract, disabled: hasContract },
        ]}
        onStepChange={(index) => onStepChange(intakeSteps[index] ?? "student")}
        activeIndex={stepIndex(step)}
        label={copyPt.studentEntry}
      />
    </div>
  );
}

function intakeDialogDescription({
  continuing,
  step,
}: {
  continuing: boolean;
  step: IntakeStep;
}): string {
  if (step === "student")
    return continuing
      ? copyPt.checkTheStudentDataAndContinueThePendingSteps
      : copyPt.searchLeadOrFillStudentsData;
  if (step === "address") return copyPt.studentHomeAddressForContract;
  if (step === "pedagogy") return "";
  if (step === "material") return copyPt.chooseTheBooksAgreeOnPaymentAndReviewThe;
  return copyPt.specifyWhoPaysTheTermAndTheMonthlyTuition;
}

export function IntakeDialogLoading({
  error,
  onRetry,
  onClose,
}: {
  error: string | undefined;
  onRetry: () => void;
  onClose: () => void;
}): ReactJSX.Element {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent className="h-[min(44rem,calc(100dvh-4rem))] w-[calc(100%-2rem)] md:w-[calc(100%-2rem)] md:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{copyPt.continueRegister}</DialogTitle>
            <DialogDescription>
              {copyPt.checkTheStudentDataAndContinueThePendingSteps}
            </DialogDescription>
          </DialogHeader>
          <div className={error ? styles.centeredState : "min-h-0 flex-1"}>
            {error ? (
              <ToastAlert variant="destructive">
                {error}
                <Button variant="secondary" onClick={onRetry}>
                  {copyPt.tryAgain2}
                </Button>
              </ToastAlert>
            ) : (
              <StudentStepSkeleton />
            )}
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

/** Field widths per row of the student step: name; birth date and documents; contacts. */
const STUDENT_ROWS = [["flex-1"], ["w-40", "flex-1", "flex-1"], ["flex-1", "flex-1"]] as const;

/** The student step in its loaded geometry: photo, then the identity and contact rows. */
function StudentStepSkeleton(): ReactJSX.Element {
  return (
    <div aria-busy="true" className="grid gap-5 pt-2">
      <p className="sr-only" role="status">
        {copyPt.loadingStudentRegistration}
      </p>
      <div className="flex items-center gap-3" aria-hidden="true">
        <InlineSkeleton shape="block" className="size-14 rounded-full" />
        <InlineSkeleton className="h-4 w-48" />
      </div>
      {STUDENT_ROWS.map((row, index) => (
        <div key={index} className="flex gap-3" aria-hidden="true">
          {row.map((width, field) => (
            <div key={field} className={`grid gap-1.5 ${width}`}>
              <InlineSkeleton className="h-3 w-20" />
              <InlineSkeleton shape="block" className="h-control-sm w-full rounded-md" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
