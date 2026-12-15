import { Button } from "@lazuli/ui";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import type { ReactElement } from "react";

import motion from "~/features/shared/form-motion.module.css";
import copyPt from "../../../../i18n/pt";
import type { EnrollmentModel, IntakeStep } from "../new-student-dialog";
import styles from "./enrollment-modal.module.css";
import { isLastStep, stepsOf } from "./steps";

type ActionsProps = { model: EnrollmentModel; go: (step: IntakeStep) => void };

function BackButton({ model, go }: ActionsProps): ReactElement {
  const steps = stepsOf(model);
  const previous = steps[steps.findIndex(({ id }) => id === model.step) - 1];
  return (
    <Button
      disabled={model.pending}
      onClick={previous ? () => go(previous.id) : model.close}
      type="button"
      variant="ghost"
    >
      {previous ? <ArrowLeft aria-hidden="true" /> : null}
      {previous ? copyPt.back2 : copyPt.cancel}
    </Button>
  );
}

/** A shorter way for who already has a contract started, or wants none now. */
function SecondaryAction({ model, go }: ActionsProps): ReactElement | null {
  const { step, pending } = model;
  if (model.existingContract) return null;
  if (step === "student" && model.visitedContract)
    return (
      <Button
        disabled={pending || Boolean(model.documents.selection?.file)}
        onClick={() => go("contract")}
        type="button"
        variant="ghost"
      >
        {copyPt.goToContract}
      </Button>
    );
  if (step !== "contract") return null;
  return (
    <Button
      disabled={pending}
      onClick={() => model.requestSave(false)}
      type="button"
      variant="ghost"
    >
      {copyPt.saveUncontracted}
    </Button>
  );
}

function PrimaryAction({ model }: { model: EnrollmentModel }): ReactElement {
  const { step, documents, offer } = model;
  const last = isLastStep(model);
  const next = stepsOf(model).find(({ id }) => id === step)?.next ?? copyPt.goToContract;
  const label = last ? copyPt.completeRegister : next;
  const waiting = step === "contract" && !offer.data;
  return (
    <Button
      data-primary
      disabled={waiting || Boolean(documents.selection?.file)}
      form="intake-enroll"
      loading={model.pending}
      type="submit"
    >
      {last ? <Check aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
      <span className={motion.value} key={label}>
        {label}
      </span>
    </Button>
  );
}

/** Back, the secondary way out and the one primary action of the step. */
export function Actions({ model, go }: ActionsProps): ReactElement {
  return (
    <div className={styles.actions}>
      <BackButton go={go} model={model} />
      <div className={styles.end}>
        <SecondaryAction go={go} model={model} />
        <PrimaryAction model={model} />
      </div>
    </div>
  );
}
