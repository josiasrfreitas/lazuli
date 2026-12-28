"use client";
import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  InlineSkeleton,
  toastManager,
} from "@lazuli/ui";
import type { ContinuityKind } from "@lazuli/domain";
import copyPt from "../../i18n/pt";
import { trpc } from "~/lib/trpc";
import { ContractConfirmationNotice } from "~/features/contracts/contract-confirmation-notice";
import type { ContractOffer, RenewalTerms } from "~/features/contracts/contract-renewal-model";
import { ContractSetup } from "~/features/contracts/contract-setup";
import type { SetupStep } from "~/features/contracts/contract-setup-model";
import layout from "~/features/contracts/contract-setup.module.css";
import { ClassReview, ClassStepFields, classSummary } from "./class-step";
import type { Continuity } from "./continuity-model";
import { useClassChoice, type ClassChoice } from "./use-class-choice";
import { useContinuityTerms } from "./use-continuity-terms";
import styles from "./continuity.module.css";

export type ContinuityDialogProps = {
  studentId: string;
  /** The stage under way this conversation starts from, when the student has more than one. */
  progressId?: string | undefined;
  /** The contract to renew, when the way here already chose one. */
  contractId?: string | undefined;
  /** How the student goes on, when the way here already says it. */
  kind?: ContinuityKind | undefined;
  /** The name of the button that opened it. */
  title: string;
  onClose: () => void;
};
type Session = Pick<ContinuityDialogProps, "onClose"> & {
  /** Closes even while the save is still settling, when leaving is otherwise held. */
  onSaved: () => void;
  onPendingChange: (busy: boolean) => void;
};

/** The next class, the books and the contract of one student, in one conversation and one save. */
export function ContinuityDialog({
  title,
  onClose,
  ...start
}: ContinuityDialogProps): ReactElement {
  const [pending, setPending] = useState(false);
  const query = trpc.continuity.read.useQuery(
    { studentId: start.studentId },
    { staleTime: 0, refetchOnMount: "always", refetchOnWindowFocus: false },
  );
  // Answers from an earlier visit are not where this conversation starts.
  const [opened, setOpened] = useState(false);
  if (!opened && query.data && query.isFetchedAfterMount) setOpened(true);
  const close = (): void => {
    if (!pending) onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPortal>
        <div className={layout.dialogScope}>
          <DialogBackdrop />
          <DialogContent data-contract-dialog="">
            <DialogHeader data-contract-header="">
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>
                {query.data?.student.fullName ?? copyPt.continuityDescription}
              </DialogDescription>
            </DialogHeader>
            {opened && query.data ? (
              <ContinuityBody
                data={query.data}
                start={start}
                onClose={close}
                onSaved={onClose}
                onPendingChange={setPending}
              />
            ) : (
              <Waiting
                message={query.isError && !query.isFetching ? query.error.message : undefined}
                retry={() => void query.refetch()}
              />
            )}
          </DialogContent>
        </div>
      </DialogPortal>
    </Dialog>
  );
}

function Waiting({
  message,
  retry,
}: {
  message: string | undefined;
  retry: () => void;
}): ReactElement {
  if (message === undefined) return <ContinuityLoading />;
  return (
    <div className={styles.feedback} role="alert">
      <p>{message}</p>
      <Button type="button" variant="secondary" onClick={retry}>
        {copyPt.tryAgain2}
      </Button>
    </div>
  );
}

type AgreedTerms = {
  terms: RenewalTerms | null;
  termsError: string | undefined;
  offer: ContractOffer | null | undefined;
};

/** The terms of the contract being renewed, or the school's when there is none. */
function useAgreedTerms(
  data: Continuity,
  renewedId: string | null,
): AgreedTerms & { waiting: boolean } {
  const terms = trpc.finance.renewalTerms.useQuery(
    { contractId: renewedId ?? "" },
    { enabled: renewedId !== null, retry: false, refetchOnWindowFocus: false },
  );
  const first = data.finance !== null && renewedId === null;
  const school = trpc.finance.readContractOffer.useQuery(undefined, {
    enabled: first,
    refetchOnWindowFocus: false,
  });
  return {
    waiting: renewedId === null ? first && school.isPending : terms.isPending,
    terms: terms.data ?? null,
    termsError: terms.error?.message,
    offer: terms.data?.offer ?? school.data,
  };
}

function ContinuityBody({
  data,
  start,
  ...session
}: Session & {
  data: Continuity;
  start: Pick<ContinuityDialogProps, "progressId" | "contractId" | "kind">;
}): ReactElement {
  const choice = useClassChoice(data, start);
  const renewedId = choice.situation?.renewedId ?? null;
  const { waiting, ...agreed } = useAgreedTerms(data, renewedId);
  if (waiting) return <ContinuityLoading />;
  return (
    <ContinuityFlow
      key={renewedId ?? "first"}
      {...session}
      data={data}
      choice={choice}
      {...agreed}
    />
  );
}

function flowSteps(choice: ClassChoice, agreeing: boolean): SetupStep[] {
  const books = agreeing || choice.situation?.materialId;
  return [
    "class",
    ...(books ? (["material"] as const) : []),
    ...(agreeing ? (["parties", "tuition"] as const) : []),
    "review",
  ];
}

function completeLabel(choice: ClassChoice, agreeing: boolean): string {
  if (agreeing) return copyPt.confirmTheRenewal;
  return choice.room ? copyPt.continuityConfirmClass : copyPt.save;
}

function ContinuityFlow({
  data,
  choice: chosen,
  terms,
  termsError,
  offer,
  onClose,
  onSaved,
  onPendingChange,
}: Session &
  AgreedTerms & {
    data: Continuity;
    choice: ClassChoice;
  }): ReactElement {
  // Terms that could not be read are not agreed on: the class still can be.
  const choice = termsError ? { ...chosen, renewing: false } : chosen;
  const model = useContinuityTerms({
    data,
    choice,
    terms,
    offer,
    onSaved: () => {
      onSaved();
      toastManager.add({ title: savedTitle(choice), type: "success" });
    },
  });
  useEffect(() => {
    onPendingChange(model.pending);
    return () => onPendingChange(false);
  }, [model.pending, onPendingChange]);
  const summary = classSummary(choice);
  // The class never depends on the school's terms, so their absence only holds the contract.
  const offered = choice.renewing ? offer : (offer ?? NO_TERMS);
  return (
    <ContractSetup
      state={model.state}
      {...(choice.renewing && terms ? { renewedFromId: terms.id } : {})}
      offer={{ data: offered ?? null, isPending: false, isError: false, refetch: () => {} }}
      pending={model.pending}
      studentKnown
      allowEnrollmentFee
      steps={flowSteps(choice, choice.renewing)}
      classStep={{
        ...summary,
        content: <ClassStepFields data={data} choice={choice} termsError={termsError} />,
        review: <ClassReview choice={choice} />,
        refuse: choice.refuse,
      }}
      reviewNotice={
        model.confirmation && (
          <ContractConfirmationNotice confirmation={model.confirmation} terms={model.confirmed} />
        )
      }
      billingFirstDueDate={{ value: model.firstDueDate, onChange: model.changeDueDate }}
      error={model.error}
      completeLabel={completeLabel(choice, choice.renewing)}
      onComplete={model.submit}
      onBack={onClose}
    />
  );
}

const NO_TERMS: ContractOffer = {
  tuitionCeilingCents: 0,
  maximumDiscountPct: 0,
  punctualityDiscountPct: 0,
  interestRatePctMonthly: 0,
  cancellationFeePct: 0,
};

function savedTitle(choice: ClassChoice): string {
  if (choice.renewing) return copyPt.renewalComplete;
  return choice.room ? copyPt.continuityClassSaved : copyPt.continuitySaved;
}

const SKELETON_FACTS = ["a", "b", "c", "d"];
const SKELETON_OPTIONS = ["a", "b", "c"];

/** The same frame and rows of the first step, so nothing moves when the values arrive. */
function ContinuityLoading(): ReactElement {
  const row = (title: ReactNode): ReactElement => (
    <div className={layout.summaryItem}>
      <span className={layout.summaryLabel}>{title}</span>
      <InlineSkeleton className="h-4 w-3/4" />
      <InlineSkeleton className="h-3 w-1/2" />
    </div>
  );
  return (
    <div className={layout.root} aria-busy="true">
      <span className="sr-only" role="status">
        {copyPt.continuityLoading}
      </span>
      <div className={layout.layout} data-summary="true" aria-hidden="true">
        <aside className={layout.summary}>
          <div className={layout.summaryHeading}>
            <h2>{copyPt.continuitySummary}</h2>
          </div>
          <div className={layout.summaryList}>
            {row(copyPt.renewalNextRoom)}
            {row(copyPt.materials)}
            {row(copyPt.guardianAndTerm)}
          </div>
        </aside>
        <div className={layout.panel}>
          <header className={layout.panelHeading}>
            <div>
              <h2>{copyPt.renewalNextRoom}</h2>
              <p>{copyPt.continuityClassIntroduction}</p>
            </div>
          </header>
          <div className={styles.step}>
            <div className={styles.standing}>
              <InlineSkeleton className="h-4 w-72" />
              <div className={styles.facts}>
                {SKELETON_FACTS.map((key) => (
                  <InlineSkeleton key={key} shape="block" className="h-9 w-20" />
                ))}
              </div>
            </div>
            <InlineSkeleton shape="block" className="h-8 w-80" />
            <div className={styles.options}>
              {SKELETON_OPTIONS.map((key) => (
                <InlineSkeleton key={key} shape="block" className="h-14 w-full" />
              ))}
            </div>
          </div>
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
