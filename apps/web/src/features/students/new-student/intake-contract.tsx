"use client";
import copyPt from "../../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import { ContractSetup } from "~/features/contracts/contract-setup";
import {
  type ContractFormState,
  type ContractOperation,
} from "~/features/contracts/new-contract-state";
import { contractInputFromFields } from "~/features/contracts/contract-form-model";
import type { SetupStep } from "~/features/contracts/contract-setup-model";
import { contractFieldsWithStudent, studentContractInput } from "./finance-model";
import type { NewStudentFields } from "./reducer";
import type { EnrollmentModel } from "./new-student-dialog";
import { Alert } from "@lazuli/ui";

type IntakeContractProps = {
  state: ContractFormState;
  student: NewStudentFields;
  existingStudentId?: string | undefined;
  offer: ContractOperation["offer"];
  pending: boolean;
  error: string;
  suggestedStageId: string | null;
  /** The registration splits the wizard: contract terms first, then material and review. */
  part: "contract" | "material";
  initialStep?: SetupStep | undefined;
  onComplete: () => void;
  onBack: () => void;
  onSaveWithout: () => void;
  onLeaveSteps: (step: SetupStep) => void;
};

const partSteps = {
  contract: ["parties", "tuition"],
  material: ["material", "review"],
} as const satisfies Record<IntakeContractProps["part"], readonly SetupStep[]>;

export function IntakeContract({
  state,
  student,
  existingStudentId,
  offer,
  pending,
  error,
  suggestedStageId,
  part,
  initialStep,
  onComplete,
  onBack,
  onSaveWithout,
  onLeaveSteps,
}: IntakeContractProps): ReactJSX.Element {
  return (
    <ContractSetup
      state={state}
      fields={contractFieldsWithStudent(state.fields, student)}
      parseInput={() =>
        existingStudentId
          ? contractInputFromFields(
              { ...state.fields, studentMode: "existing", studentId: existingStudentId },
              state.commandId.current,
            )
          : studentContractInput({
              fields: state.fields,
              student,
              commandId: state.commandId.current,
            })
      }
      offer={offer}
      pending={pending}
      studentKnown
      deferStudentValidation
      suggestedStageId={suggestedStageId}
      error={error}
      steps={partSteps[part]}
      initialStep={initialStep}
      showSummary={false}
      planBooksOnly
      onLeaveSteps={onLeaveSteps}
      completeLabel={part === "contract" ? copyPt.goToMaterials : copyPt.completeRegister}
      onComplete={onComplete}
      onBack={onBack}
      onSaveWithout={onSaveWithout}
    />
  );
}

export function EnrollmentContractFields({ model }: { model: EnrollmentModel }): ReactJSX.Element {
  if (model.existingContract)
    return (
      <Alert variant="success">
        {copyPt.thisStudentsContractAlreadyRegisteredConfirmChangesOtherSteps}
      </Alert>
    );
  return (
    <IntakeContract
      part={model.step === "material" ? "material" : "contract"}
      initialStep={model.step === "contract" ? model.contractEntry : undefined}
      onLeaveSteps={(step) => {
        model.setContractEntry(step);
        model.setStep(step === "material" || step === "review" ? "material" : "contract");
      }}
      state={model.contract}
      student={model.state.fields}
      existingStudentId={model.existingStudentId}
      offer={model.offer}
      pending={model.pending}
      error={model.error}
      suggestedStageId={model.stageId}
      onComplete={() => {
        if (model.step === "material") model.requestSave(true);
        else model.setStep("material");
      }}
      onBack={() => {
        if (model.step === "material") {
          model.setContractEntry("tuition");
          model.setStep("contract");
        } else model.setStep("pedagogy");
      }}
      onSaveWithout={() => model.requestSave(false)}
    />
  );
}
