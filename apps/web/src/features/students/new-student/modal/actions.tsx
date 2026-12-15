import { Button } from "@lazuli/ui";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import type { ReactElement } from "react";

import motion from "~/features/shared/form-motion.module.css";
import copyPt from "../../../../i18n/pt";
import type { EnrollmentModel, IntakeStep } from "../new-student-dialog";
import styles from "./enrollment-modal.module.css";
import { isLastStep, stepsOf } from "./steps";

/** Back, the secondary way out and the one primary action of the step. */
export function Actions({
  model,
  go,
}: {
  model: EnrollmentModel;
  go: (step: IntakeStep) => void;
}): ReactElement {
  const { step, existingContract, pending } = model;
  const steps = stepsOf(model);
  const index = steps.findIndex(({ id }) => id === step);
  const previous = steps[index - 1];
  const last = isLastStep(model);
  const label = last ? copyPt.completeRegister : (steps[index]?.next ?? copyPt.goToContract);
  const unsent = Boolean(model.documents.selection?.file);
  return (
    <div className={styles.actions}>
      {previous ? (
        <Button disabled={pending} onClick={() => go(previous.id)} type="button" variant="ghost">
          <ArrowLeft aria-hidden="true" />
          {copyPt.back2}
        </Button>
      ) : (
        <Button disabled={pending} onClick={model.close} type="button" variant="ghost">
          {copyPt.cancel}
        </Button>
      )}
      <div className={styles.end}>
        {step === "student" && model.visitedContract && !existingContract ? (
          <Button
            disabled={pending || unsent}
            onClick={() => go("contract")}
            type="button"
            variant="ghost"
          >
            {copyPt.goToContract}
          </Button>
        ) : null}
        {(step === "contract" || step === "review") && !existingContract ? (
          <Button
            disabled={pending}
            onClick={() => model.requestSave(false)}
            type="button"
            variant="ghost"
          >
            {copyPt.saveUncontracted}
          </Button>
        ) : null}
        <Button
          data-primary
          disabled={unsent || (step === "contract" && !model.offer.data)}
          form="intake-enroll"
          loading={pending}
          type="submit"
        >
          {last ? <Check aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
          <span className={motion.value} key={label}>
            {label}
          </span>
        </Button>
      </div>
    </div>
  );
}
