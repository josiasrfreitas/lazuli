import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { History } from "lucide-react";
import { Button, InlineSkeleton } from "@lazuli/ui";
import styles from "./finance-overview.module.css";

/** Keep the same compact summary in place while balances arrive. */
export function FinanceOverviewLoading(): ReactElement {
  return (
    <section
      className={styles.overview}
      aria-label={copyPt.loadingFinancialSummary}
      aria-busy="true"
    >
      <div className={styles.heading}>
        <div>
          <p className="font-display text-2xl font-medium">
            <InlineSkeleton shape="block" className="h-6 w-40" />
          </p>
          <p className="mt-1 text-caption">
            <InlineSkeleton className="w-64 max-w-full" />
          </p>
        </div>
        <Button variant="ghost" size="sm" disabled>
          <History aria-hidden="true" /> {copyPt.history}
        </Button>
      </div>
      <div className={styles.overviewFacts}>
        <dl className={styles.essentials}>
          {[copyPt.totalOverdue, copyPt.nextDueDate, copyPt.balanceReceivable].map((label) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                <InlineSkeleton shape="block" className="h-7 w-32 max-w-full" />
              </dd>
              <span>
                <InlineSkeleton className="w-40 max-w-full" />
              </span>
            </div>
          ))}
        </dl>
        <div className={styles.contractDates}>
          <dl className={styles.contractDatesRow}>
            {[copyPt.durationOfTheContract, copyPt.monthlyDueDate, copyPt.payer].map((label) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  <InlineSkeleton className="w-32 max-w-full" />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}
