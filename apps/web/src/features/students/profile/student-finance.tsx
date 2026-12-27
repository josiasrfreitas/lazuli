"use client";
import { useEffect, useRef, useState, type ReactElement } from "react";
import dynamic from "next/dynamic";
import { useQueryState } from "nuqs";
import { FileText } from "lucide-react";
import { Button, toastManager } from "@lazuli/ui";
import type { FinanceInstallmentRow } from "@lazuli/validators";
import { TreatmentDialog } from "~/features/financial-treatments/treatment-dialog";
import { PaymentDialog } from "~/features/installments/payment/payment-dialog";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { CancelMaterialDialog, type CancelMaterialTarget } from "./cancel-material-dialog";
import { RemovePlannedBookDialog } from "./remove-planned-book-dialog";
import { ContractRenegotiationDialog } from "./contract-renegotiation-dialog";
import { ContractRestructureDialog } from "./contract-restructure-dialog";
import { ContractTermsDialog } from "./contract-terms-dialog";
import { ContractTerminationNotice } from "./contract-termination-notice";
import { useStudentFinance, type StudentFinanceState } from "./finance-logic";
import { FinanceOverview } from "./finance-overview";
import type { StudentProfile } from "./logic";
import { PaymentReversalDialog } from "./payment-reversal-dialog";
import { ReceiptDialog } from "./receipt-dialog";
import { contractById, sellingContract, type SaleContract } from "./sell-book-model";
import { SellBookDialog, type SaleTarget } from "./sell-book-dialog";
import { openRows, type PlannedBook } from "./student-book-groups";
import { CHARGE_ACTIONS_ID, NoCharges, StudentCharges } from "./student-charges";
import { StudentPeriodPicker, useStudentPeriods } from "./student-periods";
import { ALL_PERIODS } from "./student-periods-model";
import styles from "./student-charges.module.css";

const NewContractDialog = dynamic(() =>
  import("~/features/contracts/contracts-page").then((module) => module.NewContractDialog),
);

type Summary = NonNullable<StudentFinanceState["summary"]["data"]>;
type Overlay =
  | { kind: "negotiate"; ids: string[] }
  | { kind: "manage"; contractId: string }
  | { kind: "terms"; contractId: string }
  | {
      kind: "restructure";
      contract: { id: string; startsOn: string | null; endsOn: string | null };
    }
  | { kind: "reverse" }
  | { kind: "create" }
  | null;

export function StudentFinanceSection({
  id,
  profile,
  summary,
}: {
  id: string;
  profile?: StudentProfile | undefined;
  summary?: StudentFinanceState["summary"] | undefined;
}): ReactElement {
  const periods = useStudentPeriods(id);
  const { period, contract } = periods.selection;
  const state = useStudentFinance(id, { summary, contractId: contract?.id });
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const sale = useBookSale(state, id);
  const receipt = useReceipt();
  const [cancelTarget, setCancelTarget] = useState<CancelMaterialTarget | null>(null);
  const [removeTarget, setRemoveTarget] = useState<PlannedBook | null>(null);
  const highlighted = useMaterialLink(state, {
    openBook: (orderId) => setOpened((now) => new Set([...now, orderId])),
    sell: sale.start,
  });
  const data = state.summary.data;
  return (
    <div className="grid min-w-0 gap-6">
      <FinanceStanding {...{ state, profile }} onCreate={() => setOverlay({ kind: "create" })} />
      <StudentPeriodPicker periods={periods} />
      {/* A period with no contract on record has nothing of its own to list, but may sell a book. */}
      {period && !contract ? (
        <NoCharges state={state} onSell={() => sale.start(null)} />
      ) : (
        <StudentCharges
          {...{ state, opened, highlighted }}
          actions={{
            onSell: () => sale.start(null),
            onNegotiate: (ids) => setOverlay({ kind: "negotiate", ids }),
            onReversePayment: () => setOverlay({ kind: "reverse" }),
            onManageContract: (contractId) => setOverlay({ kind: "manage", contractId }),
            onEditTerms: (contractId) => setOverlay({ kind: "terms", contractId }),
            onRestructure: (contractId) => {
              const found = data?.contracts.find((item) => item.id === contractId);
              if (found) setOverlay({ kind: "restructure", contract: found });
            },
          }}
          onToggle={(orderId) => setOpened((now) => toggled(now, orderId))}
          onCharge={sale.charge}
          onReceipt={receipt.show}
          onCancelMaterial={setCancelTarget}
          onRemovePlanned={setRemoveTarget}
        />
      )}
      <NewStudentContract {...{ id, profile, overlay, setOverlay }} />
      <StudentFinanceDialogs {...{ id, state, overlay, setOverlay }} />
      {receipt.shown && (
        <ReceiptDialog {...receipt.shown} open={receipt.open} onClose={receipt.close} />
      )}
      <BookChangeDialogs
        {...{ cancelTarget, removeTarget }}
        onClose={() => {
          setCancelTarget(null);
          setRemoveTarget(null);
        }}
      />
      <StudentBookSale
        {...{ sale, state }}
        onSold={(orderId) => {
          setOpened((now) => new Set([...now, orderId]));
          // The sale is not in a period without contract; every contract shows it.
          if (period && !contract) periods.choosePeriod(ALL_PERIODS);
        }}
      />
    </div>
  );
}

/** Confirmation dialogs for undoing a book: cancelling its sale or dropping the plan. */
function BookChangeDialogs({
  cancelTarget,
  removeTarget,
  onClose,
}: {
  cancelTarget: CancelMaterialTarget | null;
  removeTarget: PlannedBook | null;
  onClose: () => void;
}): ReactElement {
  return (
    <>
      {cancelTarget && (
        <CancelMaterialDialog
          key={cancelTarget.orderId}
          open
          target={cancelTarget}
          onClose={onClose}
        />
      )}
      {removeTarget && (
        <RemovePlannedBookDialog
          key={`${removeTarget.contractId}-${removeTarget.semester}`}
          book={removeTarget}
          onClose={onClose}
        />
      )}
    </>
  );
}

/** What the student owes; without a contract, the way to start one comes first. */
function FinanceStanding({
  state,
  profile,
  onCreate,
}: {
  state: StudentFinanceState;
  profile: StudentProfile | undefined;
  onCreate: () => void;
}): ReactElement {
  const data = state.summary.data;
  if (data?.contracts.length !== 0) return <FinanceOverview state={state} profile={profile} />;
  const hasHistory = data.installmentCount > 0;
  return (
    <>
      {!hasHistory && <ContractTerminationNotice termination={data.latestTermination} />}
      <NoContract onCreate={onCreate} />
      {hasHistory && <FinanceOverview state={state} profile={profile} />}
    </>
  );
}

function StudentBookSale({
  sale,
  state,
  onSold,
}: {
  sale: BookSale;
  state: StudentFinanceState;
  onSold: (orderId: string) => void;
}): ReactElement | null {
  const books = state.books.data;
  const summary = state.summary.data;
  if (!sale.target || !books || !summary) return null;
  return (
    <SellBookDialog
      open={sale.open}
      target={sale.target}
      books={books}
      today={summary.asOf}
      onClose={sale.close}
      finalFocus={sale.returnFocus}
      onSold={({ orderId, name }) => {
        sale.close();
        onSold(orderId);
        toastManager.add({
          title: formatMessage(copyPt.formatChargeForCreated, name),
          type: "success",
        });
      }}
    />
  );
}

function toggled(now: ReadonlySet<string>, orderId: string): ReadonlySet<string> {
  const next = new Set(now);
  if (!next.delete(orderId)) next.add(orderId);
  return next;
}

type BookSale = {
  open: boolean;
  /** Kept while the dialog leaves the screen. */
  target: SaleTarget | null;
  start: (stageId: string | null) => void;
  charge: (book: PlannedBook) => void;
  close: () => void;
  returnFocus: () => HTMLElement | null;
};

/** The hub's contract when one is chosen; otherwise the closest to today, or none. */
function saleContract({ summary, contractId }: StudentFinanceState): SaleContract | null {
  if (!summary.data) return null;
  const chosen = contractId ? contractById(summary.data, contractId) : null;
  return chosen ?? sellingContract(summary.data);
}

/** Who paid for this student last, among the charges on screen. */
function knownPayer({ books, data }: StudentFinanceState): SaleTarget["payer"] {
  const rows = [
    ...(data?.rows ?? []),
    ...(books.data?.groups.flatMap((group) => group.rows) ?? []),
  ];
  const latest = rows.toSorted((left, right) => right.dueDate.localeCompare(left.dueDate))[0];
  return latest ? { id: latest.payer.id, name: latest.payer.name } : null;
}

function useBookSale(state: StudentFinanceState, studentId: string): BookSale {
  const { summary } = state;
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<SaleTarget | null>(null);
  const opener = useRef<Element | null>(null);
  const show = (next: Pick<SaleTarget, "contract" | "stageId" | "planned">): void => {
    opener.current = document.activeElement;
    setTarget({ ...next, studentId, payer: knownPayer(state) });
    setOpen(true);
  };
  return {
    open,
    target,
    start: (stageId) => show({ contract: saleContract(state), stageId }),
    charge: (planned) => {
      const contract = summary.data && contractById(summary.data, planned.contractId);
      if (contract) show({ contract, stageId: planned.stageId, planned });
    },
    close: () => setOpen(false),
    // The menu item, or the button of a book that is now charged, is gone by then.
    returnFocus: () => {
      const previous = opener.current;
      return previous instanceof HTMLButtonElement && previous.isConnected
        ? previous
        : document.querySelector<HTMLElement>(`#${CHARGE_ACTIONS_ID}`);
    },
  };
}

function useReceipt(): {
  open: boolean;
  shown: { row: FinanceInstallmentRow; attach: boolean } | null;
  show: (row: FinanceInstallmentRow, options?: { attach: boolean }) => void;
  close: () => void;
} {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState<{ row: FinanceInstallmentRow; attach: boolean } | null>(null);
  return {
    open,
    shown,
    show: (row, options) => {
      setShown({ row, attach: options?.attach ?? false });
      setOpen(true);
    },
    close: () => setOpen(false),
  };
}

/**
 * `?material=1`, from the home and the contract list: shows the book still owed or still to be
 * charged and, when the student needs one nobody sold yet, starts the sale. Answered once.
 */
function useMaterialLink(
  { summary, books }: StudentFinanceState,
  actions: { openBook: (orderId: string) => void; sell: (stageId: string | null) => void },
): boolean {
  const [requested, setRequested] = useQueryState("material");
  const [highlighted, setHighlighted] = useState(false);
  const run = useRef(actions);
  run.current = actions;
  const answer = requested === "1" && summary.data && books.data;
  useEffect(() => {
    if (!answer || !summary.data || !books.data) return;
    const { groups, planned, suggestedStageId } = books.data;
    const owed = groups.find((group) => openRows(group).length > 0);
    if (owed) run.current.openBook(owed.orderId);
    else if (planned.length === 0 && needsBook(summary.data)) run.current.sell(suggestedStageId);
    setHighlighted(true);
    void setRequested(null);
  }, [answer, books.data, summary.data, setRequested]);
  return highlighted;
}

function needsBook(summary: Summary): boolean {
  return summary.materialNeeds.length > 0;
}

function NoContract({ onCreate }: { onCreate: () => void }): ReactElement {
  return (
    <section className={styles.noContract} aria-labelledby="finance-empty-title">
      <FileText aria-hidden="true" strokeWidth={1.5} />
      <div>
        <h2 id="finance-empty-title">{copyPt.noContractInForce}</h2>
        <p>{copyPt.tuitionAndBooksStartWithTheContract}</p>
      </div>
      <Button size="sm" onClick={onCreate}>
        {copyPt.createContract}
      </Button>
    </section>
  );
}

function NewStudentContract({
  id,
  profile,
  overlay,
  setOverlay,
}: {
  id: string;
  profile: StudentProfile | undefined;
  overlay: Overlay;
  setOverlay: (next: Overlay) => void;
}): ReactElement {
  const utils = trpc.useUtils();
  return (
    <NewContractDialog
      open={overlay?.kind === "create"}
      initialFields={{
        studentMode: "existing",
        studentId: id,
        studentName: profile?.contact.fullName ?? "",
      }}
      onOpenChange={(open) => setOverlay(open ? { kind: "create" } : null)}
      onCreated={() => {
        setOverlay(null);
        void Promise.all([
          utils.finance.invalidate(),
          utils.students.invalidate(),
          utils.dashboard.invalidate(),
        ]);
      }}
    />
  );
}

/** One dialog per overlay kind; the payment dialog stays apart, driven by the ledger. */
function OverlayDialog({
  id,
  overlay,
  onClose,
}: {
  id: string;
  overlay: NonNullable<Overlay>;
  onClose: () => void;
}): ReactElement | null {
  switch (overlay.kind) {
    case "manage": {
      return <ContractRenegotiationDialog contractId={overlay.contractId} onClose={onClose} />;
    }
    case "terms": {
      return <ContractTermsDialog contractId={overlay.contractId} onClose={onClose} />;
    }
    case "restructure": {
      return (
        <ContractRestructureDialog studentId={id} contract={overlay.contract} onClose={onClose} />
      );
    }
    case "negotiate": {
      return <TreatmentDialog studentId={id} initialIds={overlay.ids} onClose={onClose} />;
    }
    case "reverse": {
      return <PaymentReversalDialog studentId={id} onClose={onClose} />;
    }
    default: {
      return null;
    }
  }
}

function StudentFinanceDialogs({
  id,
  state,
  overlay,
  setOverlay,
}: {
  id: string;
  state: StudentFinanceState;
  overlay: Overlay;
  setOverlay: (next: Overlay) => void;
}): ReactElement {
  const close = (): void => setOverlay(null);
  return (
    <>
      {overlay && <OverlayDialog id={id} overlay={overlay} onClose={close} />}
      {state.payment && (
        <PaymentDialog
          open
          rows={[state.payment]}
          onOpenChange={(open) => {
            if (!open) state.setPayment(null);
          }}
          onRegistered={state.registered}
        />
      )}
    </>
  );
}
