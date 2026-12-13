"use client";
import copyPt from "../../../i18n/pt";
import { useQueryState } from "nuqs";
import { useRef, useState, type ReactElement } from "react";
import { FileText, ReceiptText } from "lucide-react";
import {
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  SegmentedControl,
  SegmentedControlItem,
} from "@lazuli/ui";
import type { StudentFinanceState } from "./finance-logic";
import { trpc } from "~/lib/trpc";
import type { StudentProfile } from "./logic";
import { ContractDraft } from "./contract-draft";
import type { FinanceContract } from "./contract-invoice";
import { FinanceContractTerms } from "./finance-contract-terms";
import { FinancePaymentHistory } from "./finance-payment-history";
import styles from "./finance-details-dialog.module.css";
import "./finance-details-dialog.css";

type Summary = NonNullable<StudentFinanceState["summary"]["data"]>;
type View = "contract" | "payments";

function useHasReceipts(studentId: string, open: boolean): boolean {
  const receipts = trpc.finance.studentPayments.useInfiniteQuery(
    { studentId },
    { enabled: open, getNextPageParam: (page) => page.nextCursor },
  );
  return receipts.data?.pages.some((page) => page.rows.length > 0) ?? false;
}

type FinanceDetailsProps = {
  summary: Summary;
  profile: StudentProfile;
};

export function FinanceDetails({ summary, profile }: FinanceDetailsProps): ReactElement {
  const [requested, setRequested] = useQueryState("detalhesContrato");
  const open = requested === "1";
  const [pending, setPending] = useState(false);
  const [draft, setDraft] = useState<FinanceContract | null>(null);
  const exit = useRef<() => void>(null);
  const [view, setView] = useState<View>("contract");
  const hasReceipts = useHasReceipts(profile.id, open);
  return (
    <Dialog
      open={open}
      onOpenChange={(next, event) => {
        if (draft && !next) {
          event.cancel();
          exit.current?.();
          return;
        }
        if (pending) event.cancel();
        else {
          void setRequested(next ? "1" : null);
          if (!next) setView("contract");
        }
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent
          finalFocus={() => document.querySelector<HTMLElement>("#student-finance-actions")}
          className="finance-details-dialog"
          data-preparing={draft ? "true" : undefined}
          motion="subtle"
          showCloseButton={!pending}
        >
          {draft?.draftTerms ? (
            <ContractDraft
              key={draft.id}
              profile={profile}
              terms={draft.draftTerms}
              contractId={draft.id}
              today={summary.asOf}
              onBack={() => setDraft(null)}
              exit={exit}
            />
          ) : (
            <>
              <DetailsHeader
                name={profile.contact.fullName}
                view={view}
                hasReceipts={hasReceipts}
                pending={pending}
                onChange={setView}
              />
              <DialogBody className="mt-4">
                {open && (
                  <DetailsBody
                    view={hasReceipts ? view : "contract"}
                    summary={summary}
                    profile={profile}
                    prepare={setDraft}
                    onPendingChange={setPending}
                  />
                )}
              </DialogBody>
            </>
          )}
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function DetailsHeader({
  name,
  view,
  hasReceipts,
  pending,
  onChange,
}: {
  name: string;
  view: View;
  hasReceipts: boolean;
  pending: boolean;
  onChange: (view: View) => void;
}): ReactElement {
  return (
    <DialogHeader>
      <div className={styles.header}>
        <div className={styles.identity}>
          <DialogTitle>{copyPt.contractAndDetails}</DialogTitle>
          <DialogDescription>{name}</DialogDescription>
        </div>
        {hasReceipts && (
          <div className={styles.navigation}>
            <DetailsNavigation view={view} pending={pending} onChange={onChange} />
          </div>
        )}
      </div>
    </DialogHeader>
  );
}

function DetailsBody({
  view,
  summary,
  profile,
  prepare,
  onPendingChange,
}: FinanceDetailsProps & {
  view: View;
  prepare: (contract: FinanceContract) => void;
  onPendingChange: (pending: boolean) => void;
}): ReactElement {
  if (view === "contract") return <FinanceContractTerms summary={summary} prepare={prepare} />;
  return (
    <FinancePaymentHistory
      summary={summary}
      studentId={profile.id}
      studentName={profile.contact.fullName}
      onPendingChange={onPendingChange}
    />
  );
}

function DetailsNavigation({
  view,
  pending,
  onChange,
}: {
  view: View;
  pending: boolean;
  onChange: (view: View) => void;
}): ReactElement {
  return (
    <SegmentedControl
      aria-label={copyPt.contentOfFinancialDetails}
      size="sm"
      value={view}
      disabled={pending}
      onValueChange={(next) => {
        if (next === "contract" || next === "payments") onChange(next);
      }}
    >
      <SegmentedControlItem value="contract">
        <FileText aria-hidden="true" className="mr-1.5 size-3.5" /> {copyPt.contract}
      </SegmentedControlItem>
      <SegmentedControlItem value="payments">
        <ReceiptText aria-hidden="true" className="mr-1.5 size-3.5" /> {copyPt.receipts2}
      </SegmentedControlItem>
    </SegmentedControl>
  );
}
