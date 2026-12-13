import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@lazuli/ui";
import type { StudentFinanceSummary } from "@lazuli/domain";
import { StudentPayments } from "./student-payments";
import { FinanceHistoryDialog } from "./finance-history-dialog";
import styles from "./finance-details-dialog.module.css";

export function FinancePaymentHistory({
  summary,
  studentId,
  studentName,
  onPendingChange,
}: {
  summary: StudentFinanceSummary;
  studentId: string;
  studentName: string;
  onPendingChange: (pending: boolean) => void;
}): ReactElement {
  return (
    <div className={styles.history}>
      <div className={styles.historyHeading}>
        <h3>{copyPt.studentReceipts}</h3>
        <p>{copyPt.latestFirstSelectToSeeTheReceipts}</p>
      </div>
      <StudentPayments studentId={studentId} onPendingChange={onPendingChange} />
      {summary.history.settledCount > 0 && <PaymentBehavior history={summary.history} />}
      <div className={styles.historyFooter}>
        <div className={styles.activityLink}>
          <FinanceHistoryDialog studentId={studentId} studentName={studentName} />
          <span>{copyPt.activitiesAndTreatatives}</span>
        </div>
        <Button
          variant="link"
          size="inline"
          nativeButton={false}
          render={<Link href={`/recebiveis?aluno=${studentId}`} />}
        >
          {copyPt.seeRecoveriesInReceipts} <ArrowUpRight aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

function PaymentBehavior({ history }: { history: StudentFinanceSummary["history"] }): ReactElement {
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
