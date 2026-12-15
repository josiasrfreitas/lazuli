import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import type { StudentFinanceSummary } from "@lazuli/domain";
import styles from "./payment-behavior.module.css";

/** How punctual the settled charges were; closed until someone asks. */
export function PaymentBehavior({
  history,
}: {
  history: StudentFinanceSummary["history"];
}): ReactElement {
  return (
    <details className={styles.behavior}>
      <summary>
        {copyPt.analysisOfPunctuality} {behaviorLabel(history.paymentState)}
      </summary>
      <p>
        {history.settledCount === 0
          ? copyPt.theAnalysisWillAppearAfterTheFirstDischarges
          : copyPt.considerDateWhichEachInstallmentWasFullyPaid}
      </p>
      {history.settledCount > 0 && (
        <dl>
          <BehaviorFact label={copyPt.upToDate} value={String(history.onTimeCount)} />
          <BehaviorFact label={copyPt.late} value={String(history.lateCount)} />
          <BehaviorFact
            label={copyPt.mediumDelay}
            value={
              history.averageLateDays === null
                ? "—"
                : formatMessage(copyPt.formatDays, history.averageLateDays)
            }
          />
        </dl>
      )}
    </details>
  );
}

function BehaviorFact({ label, value }: { label: string; value: string }): ReactElement {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function behaviorLabel(state: StudentFinanceSummary["history"]["paymentState"]): string {
  switch (state) {
    case "RECURRING_DELAY": {
      return copyPt.recurringDelays;
    }
    case "OCCASIONAL_DELAY": {
      return copyPt.timeDelay;
    }
    case "ON_TIME": {
      return copyPt.paymentsOnADayBasis;
    }
    case "INSUFFICIENT_HISTORY": {
      return copyPt.historyInTraining;
    }
  }
}
