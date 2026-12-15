"use client";
import type { ReactElement } from "react";
import rail from "~/components/record-tabs-rail.module.css";
import { MORE_TRIGGER_ID } from "./more-trigger";
import type { MoreProps } from "./rail";
import styles from "./ficha.module.css";

/** D: no menu. Each option is a plain button under the tabs and opens its dialog. */
export function MoreDirect({ options, onChoose }: MoreProps): ReactElement {
  return (
    <div className={styles.direct} role="group" aria-label="Ações do aluno">
      {options.map(({ id, label, icon: Icon }, index) => (
        <button
          key={id}
          id={index === 0 ? MORE_TRIGGER_ID : undefined}
          type="button"
          aria-haspopup="dialog"
          className={styles.moreTrigger}
          onClick={() => onChoose(id)}
        >
          <Icon aria-hidden="true" />
          <span className={rail.railLabel}>{label}</span>
        </button>
      ))}
    </div>
  );
}
