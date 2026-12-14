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
  PencilLoader,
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

const intakeSteps = ["student", "address", "pedagogy", "contract", "material"] as const;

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
      data-wide={step !== "student" && step !== "address"}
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
            <DialogDescription
              className={["student", "address"].includes(step) ? "sr-only" : undefined}
            >
              {description}
            </DialogDescription>
          </DialogHeader>
        </div>
      )}
      {step === "pedagogy" && (
        <div className={styles.pedagogyTitle}>
          <DialogHeader className="pr-0">
            <DialogTitle>{copyPt.inputClass}</DialogTitle>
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
  if (step === "address") return copyPt.searchStudentsAddressCheckDataYouFillOutManually;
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
          <div className={styles.centeredState}>
            {error ? (
              <ToastAlert variant="destructive">
                {error}
                <Button variant="secondary" onClick={onRetry}>
                  {copyPt.tryAgain2}
                </Button>
              </ToastAlert>
            ) : (
              <PencilLoader label={copyPt.loadingStudentRegistration} />
            )}
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
