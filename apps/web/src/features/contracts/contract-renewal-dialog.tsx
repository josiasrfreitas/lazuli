"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import type { RouterOutputs } from "@lazuli/api";
import {
  ToastAlert,
  Button,
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  InlineSkeleton,
} from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { ContractSetup } from "~/features/contracts/contract-setup";
import { RenewalConfirmationNotice } from "./contract-renewal-confirmation";
import { useRenewalModel } from "./contract-renewal-model";
import layout from "~/features/contracts/contract-setup.module.css";
import styles from "./contract-renewal.module.css";

type Props = { contractId: string; onClose: () => void; onSaved: () => void };
type RenewalTerms = RouterOutputs["finance"]["renewalTerms"];
const SKELETON_FIELD_COUNT = 4;

export function RenewalDialog(props: Props): ReactElement {
  const query = trpc.finance.renewalTerms.useQuery({ contractId: props.contractId });
  const [pending, setPending] = useState(false);
  const close = (): void => {
    if (!pending) props.onClose();
  };
  return (
    <RenewalShell
      onClose={close}
      description={
        query.data
          ? formatMessage(copyPt.formatReviewTheRenewalTerms, query.data.student.fullName)
          : copyPt.reviewTheTermsOfTheRenewal
      }
    >
      {query.data ? (
        <div className={styles.ready}>
          <RenewalFields
            key={props.contractId}
            {...props}
            data={query.data}
            onPendingChange={setPending}
          />
        </div>
      ) : (
        <RenewalPending
          error={Boolean(query.error)}
          loading={query.isFetching}
          retry={() => void query.refetch()}
        />
      )}
    </RenewalShell>
  );
}

function RenewalPending({
  error,
  loading,
  retry,
}: {
  error: boolean;
  loading: boolean;
  retry: () => void;
}): ReactElement {
  if (!error) return <RenewalLoading />;
  return (
    <div className={styles.feedback}>
      <ToastAlert variant="destructive">{copyPt.couldNotLoadPreviousTerms}</ToastAlert>
      <Button variant="secondary" loading={loading} onClick={retry}>
        {copyPt.tryAgain2}
      </Button>
    </div>
  );
}

function RenewalShell({
  onClose,
  description,
  children,
}: {
  onClose: () => void;
  description: string;
  children: ReactNode;
}): ReactElement {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPortal>
        <div className={layout.dialogScope}>
          <DialogBackdrop />
          <DialogContent data-contract-dialog="">
            <DialogHeader data-contract-header="">
              <DialogTitle>{copyPt.reEnrollment}</DialogTitle>
              <DialogDescription>{description}</DialogDescription>
            </DialogHeader>
            {children}
          </DialogContent>
        </div>
      </DialogPortal>
    </Dialog>
  );
}

function RenewalFields({
  data,
  onClose,
  onSaved,
  onPendingChange,
}: Props & { data: RenewalTerms; onPendingChange: (pending: boolean) => void }): ReactElement {
  const model = useRenewalModel({ data, onClose, onSaved });
  useEffect(() => {
    onPendingChange(model.pending);
  }, [model.pending, onPendingChange]);
  const close = (): void => {
    if (!model.pending) onClose();
  };
  return (
    <ContractSetup
      state={model.state}
      renewedFromId={data.id}
      offer={{ data: data.offer, isPending: false, isError: false, refetch: () => {} }}
      pending={model.pending}
      studentKnown
      allowEnrollmentFee
      advisoryLimits
      reviewNotice={
        model.confirmation && (
          <RenewalConfirmationNotice
            confirmation={model.confirmation}
            confirmed={model.confirmed}
            invalid={model.confirmationError}
            onConfirm={model.confirm}
          />
        )
      }
      billingFirstDueDate={{ value: model.firstDueDate, onChange: model.changeDueDate }}
      error={model.error}
      completeLabel="Confirmar rematrícula"
      onRestoreTerms={model.restoreTerms}
      onComplete={model.submit}
      onBack={close}
    />
  );
}

function RenewalLoading(): ReactElement {
  return (
    <div className={layout.root} aria-busy="true" aria-label={copyPt.loadingRenewal}>
      <span className="sr-only" role="status">
        {copyPt.loadingTermsOfContract}
      </span>
      <div className={layout.layout} aria-hidden="true">
        <aside className={`${layout.summary} ${styles.skeletonSummary}`}>
          <div className={layout.summaryHeading}>
            <h2>{copyPt.summaryOfTheContract}</h2>
          </div>
          <div className={layout.summaryList}>
            {[copyPt.guardianAndTerm, copyPt.tuitionPayments, "Material", copyPt.review].map(
              (title) => (
                <div key={title} className={layout.summaryItem}>
                  <span className={layout.summaryLabel}>{title}</span>
                  <InlineSkeleton className="h-4 w-3/4" />
                  <InlineSkeleton className="h-3 w-1/2" />
                </div>
              ),
            )}
          </div>
        </aside>
        <div className={layout.panel}>
          <header className={layout.panelHeading}>
            <div>
              <h2>{copyPt.guardianAndTerm}</h2>
              <p>{copyPt.loadingTermsOfContract}</p>
            </div>
            <span>{copyPt.value1Of4}</span>
          </header>
          <RenewalSkeletonFields />
        </div>
      </div>
      <div className={layout.footer}>
        <div className={layout.footerActions}>
          <Button size="compact-responsive" variant="ghost" disabled>
            {copyPt.back2}
          </Button>
          <Button size="compact-responsive" disabled>
            {copyPt.continue}
          </Button>
        </div>
      </div>
    </div>
  );
}

function RenewalSkeletonFields(): ReactElement {
  return (
    <div className={styles.skeletonFields}>
      {[copyPt.financialOfficer, copyPt.contractPeriod].map((title) => (
        <div key={title} className={styles.skeletonGroup}>
          <h3>{title}</h3>
          <div className={styles.skeletonRow}>
            {Array.from({ length: SKELETON_FIELD_COUNT }, (_value, field) => (
              <div key={field} className={styles.skeletonField}>
                <InlineSkeleton className="h-3 w-24" />
                <InlineSkeleton shape="block" className="h-9 w-full" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
