import copyPt from "../../../../i18n/pt";
import type { EnrollmentModel, IntakeStep } from "../new-student-dialog";
import { validateDados } from "../reducer";

export type Step = { id: IntakeStep; label: string; next: string };

const STEPS: readonly Step[] = [
  { id: "student", label: copyPt.studentAndAddress, next: copyPt.goToAcademic },
  { id: "pedagogy", label: copyPt.academics, next: copyPt.goToContract },
  { id: "contract", label: copyPt.contract, next: copyPt.goToReview },
  { id: "review", label: copyPt.check, next: copyPt.completeRegister },
];

/** A student who already has a contract finishes on the class: there is nothing left to agree. */
export function stepsOf({ existingContract }: Pick<EnrollmentModel, "existingContract">): Step[] {
  return STEPS.filter(({ id }) => id !== "review" || !existingContract);
}

/** The last step this registration can reach. */
export function isLastStep({ step, existingContract }: EnrollmentModel): boolean {
  return step === "review" || (step === "pedagogy" && Boolean(existingContract));
}

/** Whether the step has what it asks for, whatever the step that is open. */
export function stepDone(id: IntakeStep, model: EnrollmentModel): boolean {
  // The papers have their own list and count, so they do not hold the mark of the step.
  if (id === "student")
    return Object.keys(validateDados(model.state.fields, model.today)).length === 0;
  if (id === "pedagogy") return Boolean(model.selected || model.existingEnrollment);
  if (id === "contract")
    return Boolean(model.existingContract) || (model.visitedContract && model.step === "review");
  return false;
}
