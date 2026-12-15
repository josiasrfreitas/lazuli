import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { useArrival } from "@lazuli/ui";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import type { StudentFinanceSummary } from "@lazuli/domain";
import { TweenedValue } from "~/features/analytics/card-frame";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { ProfileError } from "./profile-shared";
import type { StudentFinanceState } from "./finance-logic";
import type { StudentProfile } from "./logic";
import { FinanceHistoryDialog } from "./finance-history-dialog";
import { ContractTerminationNotice } from "./contract-termination-notice";
import { FinanceOverviewLoading } from "./finance-overview-loading";
import { FinanceContractDates } from "./finance-contract-dates";
import styles from "./finance-overview.module.css";

const DEBT_TEXT = "text-destructive";
const STANDARD_TEXT = "text-heading";

export function FinanceOverview({
  state,
  profile,
}: {
  state: StudentFinanceState;
  profile?: StudentProfile | undefined;
}): ReactElement {
  const { summary } = state;
  const arrival = useArrival(Boolean(summary.data && profile));
  if (summary.isError)
    return (
      <ProfileError
        message={copyPt.couldNotLoadFinancialSummary}
        onRetry={() => void summary.refetch()}
        isRetrying={summary.isFetching}
      />
    );
  if (!summary.data || !profile) return <FinanceOverviewLoading />;
  return (
    <section aria-label={copyPt.financialSummary} className={styles.overview}>
      <ContractTerminationNotice termination={summary.data.latestTermination} />
      <div className={styles.heading}>
        <FinanceBalanceHeading
          summary={summary.data}
          contractTerminated={Boolean(
            summary.data.latestTermination && summary.data.contracts.length === 0,
          )}
          hasDebt={summary.data.overdueCount > 0}
          arrival={arrival}
        />
        <FinanceHistoryDialog
          studentId={profile.id}
          studentName={profile.contact.fullName}
          history={summary.data.history}
        />
      </div>
      <div className={styles.overviewFacts}>
        <FinanceEssentials summary={summary.data} arrival={arrival} />
        <FinanceContractDates summary={summary.data} arrival={arrival} />
      </div>
    </section>
  );
}

function FinanceEssentials({
  summary,
  arrival,
}: {
  summary: NonNullable<StudentFinanceState["summary"]["data"]>;
  arrival: string | undefined;
}): ReactElement {
  return (
    <dl className={styles.essentials}>
      <div data-overdue={summary.overdueCount > 0 || undefined}>
        <dt>{copyPt.totalOverdue}</dt>
        <dd className={arrival}>
          <Money cents={summary.overdueCents} />
        </dd>
        <span className={arrival}>
          {summary.overdueCount > 0
            ? `${summary.overdueCount} ${summary.overdueCount === 1 ? copyPt.lateBilling : copyPt.lateBilling2}`
            : copyPt.noLateCharges}
        </span>
      </div>
      <div>
        <dt>{copyPt.nextDueDate}</dt>
        <dd className={arrival}>
          {summary.nextDueDate ? <Money cents={summary.nextDueCents} /> : "—"}
        </dd>
        <span className={arrival}>
          {summary.nextDueDate ? formatDateOnlyBR(summary.nextDueDate) : copyPt.noFutureBilling}
        </span>
      </div>
      <div>
        <dt>{copyPt.balanceReceivable}</dt>
        <dd className={arrival}>
          <Money cents={summary.outstandingCents} />
        </dd>
        <span className={arrival}>{copyPt.includesOverdueAndUpcomingCharges}</span>
      </div>
    </dl>
  );
}

/** A balance glides to its new value after a payment, instead of jumping. */
function Money({ cents }: { cents: number }): ReactElement {
  return (
    <b className={styles.money}>
      <TweenedValue value={cents} format={(value) => money(Math.round(value))} />
    </b>
  );
}

function FinanceBalanceHeading({
  summary,
  contractTerminated,
  hasDebt,
  arrival,
}: {
  summary: StudentFinanceSummary;
  contractTerminated: boolean;
  hasDebt: boolean;
  arrival: string | undefined;
}): ReactElement {
  return (
    <div className={arrival}>
      <h2
        className={`flex items-center gap-3 font-display text-2xl font-medium ${hasDebt ? DEBT_TEXT : STANDARD_TEXT}`}
      >
        {financeBalanceLabel(summary, contractTerminated)}
        <FinanceBalanceIcon hasDebt={hasDebt} installmentCount={summary.installmentCount} />
      </h2>
      <p className="mt-1 text-caption text-muted-foreground">
        {financeBalanceDescription(summary, hasDebt)}
      </p>
    </div>
  );
}

function FinanceBalanceIcon({
  hasDebt,
  installmentCount,
}: {
  hasDebt: boolean;
  installmentCount: number;
}): ReactElement | null {
  if (hasDebt) return <AlertCircle className="size-5 shrink-0 text-destructive" aria-hidden />;
  if (installmentCount > 0)
    return <CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden />;
  return null;
}

function financeBalanceDescription(summary: StudentFinanceSummary, hasDebt: boolean): string {
  if (hasDebt)
    return formatMessage(
      copyPt.formatLongestDelayDays,
      summary.overdueCount,
      summary.overdueCount === 1 ? copyPt.collectionDue : copyPt.overdueCharges,
      summary.oldestOverdueDays,
    );
  return settledNote(summary.history) ?? copyPt.newChargesAndReceiptsWillAppearHere;
}

/** How the paid charges were paid; the next due date already has its own figure below. */
function settledNote({
  settledCount,
  lateCount,
}: StudentFinanceSummary["history"]): string | undefined {
  if (settledCount === 0) return undefined;
  if (settledCount === 1)
    return lateCount === 0 ? copyPt.oneChargePaidOnTime : copyPt.oneChargePaidLate;
  return lateCount === 0
    ? formatMessage(copyPt.formatChargesPaidAllOnTime, settledCount)
    : formatMessage(copyPt.formatChargesPaidLate, settledCount, lateCount);
}

function financeBalanceLabel(summary: StudentFinanceSummary, contractTerminated: boolean): string {
  if (summary.installmentCount === 0) return copyPt.noRelatedCharges;
  if (summary.debtState === "SEVERE_OVERDUE") return copyPt.severeDependencePriorityAction;
  if (summary.debtState !== "NO_OVERDUE") return copyPt.latePayment;
  if (summary.outstandingCents === 0) return copyPt.noBalanceToBeReceived;
  return contractTerminated ? copyPt.balanceOutstandingAfterTermination : copyPt.upToDate;
}
