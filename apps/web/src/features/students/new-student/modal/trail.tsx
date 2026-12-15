import { Check } from "lucide-react";
import type { ReactElement } from "react";

import motion from "~/features/shared/form-motion.module.css";
import copyPt from "../../../../i18n/pt";
import type { EnrollmentModel, IntakeStep } from "../new-student-dialog";
import type { ContractDraft } from "./contract-draft";
import styles from "./enrollment-modal.module.css";
import { Value } from "./fields";
import { stepDone, stepsOf } from "./steps";
import { stepOutcome } from "./summary-model";

/** The steps and what was agreed in each. The open one shows no result: it is being written. */
export function Trail({
  model,
  draft,
  go,
}: {
  model: EnrollmentModel;
  draft: ContractDraft;
  go: (step: IntakeStep) => void;
}): ReactElement {
  return (
    <ol aria-label={copyPt.studentEntry} className={styles.trail}>
      {stepsOf(model).map(({ id, label }, position) => {
        const current = id === model.step;
        const done = !current && stepDone(id, model);
        const outcome = done ? stepOutcome(id, { model, draft }) : "";
        return (
          <li data-done={done || undefined} key={id}>
            <button
              aria-current={current ? "step" : undefined}
              disabled={id === "contract" && Boolean(model.existingContract)}
              onClick={() => go(id)}
              type="button"
            >
              <span className={styles.marker}>
                {done ? (
                  <Check aria-hidden="true" className={`size-3.5 ${motion.pop}`} />
                ) : (
                  position + 1
                )}
              </span>
              <span className={styles.step}>
                <strong>{label}</strong>
                {outcome ? (
                  <small title={outcome}>
                    <Value>{outcome}</Value>
                  </small>
                ) : null}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
