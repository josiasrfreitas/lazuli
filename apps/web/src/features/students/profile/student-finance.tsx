"use client";
import { useEffect, useRef, useState, type ReactElement } from "react";
import dynamic from "next/dynamic";
import { useQueryState } from "nuqs";
import { FileText } from "lucide-react";
import { saoPauloDateOnly } from "@lazuli/domain";
import { Button, toastManager } from "@lazuli/ui";
import type { FinanceInstallmentRow } from "@lazuli/validators";
import { TreatmentDialog } from "~/features/financial-treatments/treatment-dialog";
import { PaymentDialog } from "~/features/installments/payment/payment-dialog";
import { chargeLabel } from "~/features/installments/view-model";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { CancelMaterialDialog, type CancelMaterialTarget } from "./cancel-material-dialog";
import { RemovePlannedBookDialog } from "./remove-planned-book-dialog";
import { ContractRenegotiationDialog } from "./contract-renegotiation-dialog";
import { ContractEditorDialog } from "./contract-editor-dialog";
import { ContractLine, contractName, useStudentContracts } from "./contract-line";
import { ContractTerminationNotice } from "./contract-termination-notice";
import { useStudentFinance, type StudentFinanceState } from "./finance-logic";
import { FinanceOverview } from "./finance-overview";
import type { StudentProfile } from "./logic";
import { PaymentReversalDialog } from "./payment-reversal-dialog";
import { ReceiptDialog } from "./receipt-dialog";
import { contractById, sellingContract, type SaleContract } from "./sell-book-model";
import { SellBookDialog, type SaleTarget } from "./sell-book-dialog";
import { ChargeDialogs, type ChargeOverlay } from "./charge-dialogs";
import { chargeName } from "./charge-columns";
import { NEW_CHARGE_ID, StudentCharges } from "./student-charges";
import type { StudentContract } from "./student-contracts-model";
import type { PlannedBook } from "./uncharged-books";
import styles from "./student-charges.module.css";

const NewContractDialog = dynamic(() =>
  import("~/features/contracts/contracts-page").then((module) => module.NewContractDialog),
);

type Summary = NonNullable<StudentFinanceState["summary"]["data"]>;
type Overlay =
  | { kind: "negotiate"; ids: string[] }
  | { kind: "manage"; contractId: string }
  | { kind: "edit"; contract: StudentContract }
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
  const contracts = useStudentContracts(id);
  const state = useStudentFinance(id, {
    summary,
    contractId: contracts.selection.chosen?.id,
    scopeReady: contracts.ready,
  });
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [charge, setCharge] = useState<ChargeOverlay>(null);
  const sale = useBookSale(state, {
    contracts: contracts.contracts,
    onNoContract: () => setCharge({ kind: "new", charge: "MATERIAL" }),
  });
  const receipt = useReceipt();
  const [cancelTarget, setCancelTarget] = useState<CancelMaterialTarget | null>(null);
  const [removeTarget, setRemoveTarget] = useState<PlannedBook | null>(null);
  useMaterialLink(state, {
    showBooks: () => state.setOrigins(["MATERIAL"]),
    sell: sale.start,
  });
  return (
    <div className="grid min-w-0 gap-6">
      <FinanceStanding {...{ state, profile }} onCreate={() => setOverlay({ kind: "create" })} />
      <ContractLine
        contracts={contracts}
        onEdit={(contract) => setOverlay({ kind: "edit", contract })}
      />
      <StudentCharges
        {...{ state, contracts }}
        actions={{
          onNewCharge: () => setCharge({ kind: "new" }),
          onNegotiate: (ids) => setOverlay({ kind: "negotiate", ids }),
          onReversePayment: () => setOverlay({ kind: "reverse" }),
          onManageContract: (contractId) => setOverlay({ kind: "manage", contractId }),
        }}
        onEdit={(row, edit) => setCharge({ kind: "edit", row, edit })}
        onRemove={(row, removal) => {
          if (removal.kind === "book") setCancelTarget(cancelledBook(state, row));
          else setCharge({ kind: "remove", row, removal });
        }}
        onCharge={sale.charge}
        onReceipt={receipt.show}
        onRemovePlanned={setRemoveTarget}
      />
      <ChargeDialogs
        {...{ id, profile, state, contracts, charge }}
        onSellBook={(owner) => {
          setCharge(null);
          sale.sellTo(owner);
        }}
        onClose={() => setCharge(null)}
      />
      <NewStudentContract {...{ id, profile, overlay, setOverlay }} />
      <StudentFinanceDialogs {...{ id, state, overlay, setOverlay }} />
      <ShownReceipt receipt={receipt} />
      <BookChangeDialogs
        {...{ cancelTarget, removeTarget }}
        onClose={() => {
          setCancelTarget(null);
          setRemoveTarget(null);
        }}
      />
      <StudentBookSale {...{ sale, state }} />
    </div>
  );
}

function ShownReceipt({
  receipt: { shown, open, close },
}: {
  receipt: ReturnType<typeof useReceipt>;
}): ReactElement | null {
  if (!shown) return null;
  return (
    <ReceiptDialog
      attach={shown.attach}
      installmentId={shown.row.installmentId}
      onClose={close}
      open={open}
      subject={receiptSubject(shown.row)}
    />
  );
}

function receiptSubject(row: FinanceInstallmentRow): string {
  const name = row.material?.name ?? chargeLabel(row);
  return row.scheduleTotal === 1
    ? name
    : formatMessage(copyPt.formatInstallmentOf2, name, row.sequenceNumber, row.scheduleTotal);
}

/** Cancelling a book ends its whole sale, so the amount shown covers every open installment. */
function cancelledBook(
  { books }: StudentFinanceState,
  row: FinanceInstallmentRow,
): CancelMaterialTarget {
  const rows = books.data?.groups.find((group) => group.orderId === row.orderId)?.rows ?? [row];
  return {
    orderId: row.orderId,
    name: chargeName(row),
    openCents: rows.reduce((sum, item) => sum + item.collectibleBalanceCents, 0),
  };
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
}: {
  sale: BookSale;
  state: StudentFinanceState;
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
      onSold={({ name }) => {
        sale.close();
        toastManager.add({
          title: formatMessage(copyPt.formatChargeForCreated, name),
          type: "success",
        });
      }}
    />
  );
}

type BookSale = {
  open: boolean;
  /** Kept while the dialog leaves the screen. */
  target: SaleTarget | null;
  start: (stageId: string | null) => void;
  /** From "Nova cobrança", which already chose the contract or, without one, who pays. */
  sellTo: Parameters<typeof ChargeDialogs>[0]["onSellBook"];
  charge: (book: PlannedBook) => void;
  close: () => void;
  returnFocus: () => HTMLElement | null;
};

function useBookSale(
  { summary, contractId }: StudentFinanceState,
  { contracts, onNoContract }: { contracts: readonly StudentContract[]; onNoContract: () => void },
): BookSale {
  const byId = (id: string): SaleContract | null =>
    summary.data ? contractById(contracts, { summary: summary.data, id }) : null;
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<SaleTarget | null>(null);
  const opener = useRef<Element | null>(null);
  const show = (next: SaleTarget): void => {
    if (!next.contract && !next.buyer) return;
    opener.current = document.activeElement;
    setTarget(next);
    setOpen(true);
  };
  return {
    open,
    target,
    start: (stageId) => {
      // The contract on screen when one is chosen; otherwise the one in force today.
      const contract = contractId
        ? byId(contractId)
        : summary.data && sellingContract(summary.data);
      if (contract) show({ contract, stageId });
      else onNoContract();
    },
    sellTo: (owner) => {
      if ("buyer" in owner) show({ contract: null, buyer: owner.buyer, stageId: null });
      else show({ contract: byId(owner.contractId), stageId: null });
    },
    charge: (planned) => {
      show({ contract: byId(planned.contractId), stageId: planned.stageId, planned });
    },
    close: () => setOpen(false),
    // The dialog before it, or the button of a book that is now charged, is gone by then.
    returnFocus: () => {
      const previous = opener.current;
      return previous instanceof HTMLButtonElement && previous.isConnected
        ? previous
        : document.querySelector<HTMLElement>(`#${NEW_CHARGE_ID}`);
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
  actions: { showBooks: () => void; sell: (stageId: string | null) => void },
): void {
  const [requested, setRequested] = useQueryState("material");
  const run = useRef(actions);
  run.current = actions;
  const answer = requested === "1" && summary.data && books.data;
  useEffect(() => {
    if (!answer || !summary.data || !books.data) return;
    const { groups, planned, suggestedStageId } = books.data;
    const owed = groups.some((group) => group.rows.some((row) => row.collectibleBalanceCents > 0));
    if (owed) run.current.showBooks();
    else if (planned.length === 0 && needsBook(summary.data)) run.current.sell(suggestedStageId);
    void setRequested(null);
  }, [answer, books.data, summary.data, setRequested]);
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
  today,
  onClose,
}: {
  id: string;
  overlay: NonNullable<Overlay>;
  today: string;
  onClose: () => void;
}): ReactElement | null {
  switch (overlay.kind) {
    case "manage": {
      return <ContractRenegotiationDialog contractId={overlay.contractId} onClose={onClose} />;
    }
    case "edit": {
      return (
        <ContractEditorDialog
          contractId={overlay.contract.id}
          name={contractName(overlay.contract)}
          today={today}
          onClose={onClose}
        />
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
  const today = state.summary.data?.asOf ?? saoPauloDateOnly(new Date());
  return (
    <>
      {overlay && <OverlayDialog {...{ id, overlay }} today={today} onClose={close} />}
      {state.payment && (
        <PaymentDialog
          open
          rows={[state.payment]}
          onOpenChange={(open) => {
            if (!open) state.setPayment(null);
          }}
          onRegistered={state.registered}
          focusAfter={() => document.querySelector<HTMLElement>("#student-charges-heading")}
        />
      )}
    </>
  );
}
