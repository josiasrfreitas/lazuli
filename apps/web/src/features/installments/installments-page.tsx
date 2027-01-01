"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import {
  useCallback,
  useEffect,
  useId,
  useState,
  type ComponentProps,
  type Dispatch,
  type ReactElement,
  type SetStateAction,
} from "react";
import { useRouter } from "next/navigation";
import { DollarSign, Handshake, X } from "lucide-react";
import { isNegotiableInstallment } from "@lazuli/domain";
import { Button, DataTablePage, FloatingToolbar, TablePagination } from "@lazuli/ui";
import {
  financeInstallmentsPaginationPolicy,
  financeOverduePaginationPolicy,
  MAX_PAYMENT_INSTALLMENTS,
  type FinanceInstallmentRow,
} from "@lazuli/validators";
import { tablePaginationPropsFor } from "~/lib/pagination";
import { useAnnouncePayment } from "./announce-payment";
import { hasInstallmentFilters, type InstallmentFilters } from "./filters";
import { InstallmentActionsContext } from "./installment-actions";
import { InstallmentsTable } from "./installments-table";
import { InstallmentProofDialog } from "./installment-proof-dialog";
import { installmentColumnMode } from "./column-policy";
import { useInstallments, type InitialInstallmentsData } from "./logic";
import { TreatmentDialog } from "~/features/financial-treatments/treatment-dialog";
import { ReceiveSheet } from "./receive-sheet";
import { PaymentDialog } from "./payment/payment-dialog";
import type { RegisteredPayment } from "./payment/registered-payment";
import {
  PaymentSelectionContext,
  toggleSelected,
  toggleVisibleSelection,
} from "./payment/selection";
import { financeLink } from "~/features/students/finance-link";
import { InstallmentsControls } from "./installments-controls";

const MAX_NEGOTIATION_INSTALLMENTS = 100;

type EntrySession = {
  /** Every opening is a payment of its own; nothing of a cancelled one comes back. */
  session: { id: string; rows: FinanceInstallmentRow[] } | null;
  open: boolean;
  begin: (rows: FinanceInstallmentRow[]) => void;
  setOpen: (open: boolean) => void;
  complete: (payment: RegisteredPayment, continues: boolean) => void;
};

function useEntrySession(clear: () => void): EntrySession {
  const [session, setSession] = useState<EntrySession["session"]>(null);
  const [open, setOpen] = useState(false);
  const announcePayment = useAnnouncePayment();
  return {
    session,
    open,
    setOpen,
    begin: (rows) => {
      setSession({ id: crypto.randomUUID(), rows });
      setOpen(true);
    },
    complete: (payment, continues) => {
      clear();
      // While it stays open the dialog says it itself, over the next payment.
      if (continues) return;
      setOpen(false);
      void announcePayment(payment);
    },
  };
}

function SelectionToolbar({
  count,
  negotiable,
  outside,
  clear,
  begin,
  negotiate,
}: {
  count: number;
  negotiable: number;
  outside: number;
  clear: () => void;
  begin: () => void;
  negotiate: () => void;
}): ReactElement {
  const limitId = useId();
  const tooMany = count > MAX_PAYMENT_INSTALLMENTS;
  return (
    <FloatingToolbar aria-label={copyPt.selectedReceivables}>
      <Button size="icon-sm" variant="ghost" aria-label={copyPt.clearSelection} onClick={clear}>
        <X aria-hidden="true" />
      </Button>
      <span role="status" className="text-caption">
        {count} {copyPt.selectedPlural}
        {outside > 0 ? formatMessage(copyPt.formatOutOfView, outside) : ""}
      </span>
      {negotiable > 0 && (
        <Button
          size="sm"
          variant="secondary"
          onClick={negotiate}
          disabled={negotiable > MAX_NEGOTIATION_INSTALLMENTS}
        >
          <Handshake aria-hidden="true" />
          {negotiable === count
            ? copyPt.negotiate
            : formatMessage(copyPt.formatNegotiateOverdue, negotiable)}
        </Button>
      )}
      {negotiable > MAX_NEGOTIATION_INSTALLMENTS && (
        <span className="text-caption">{copyPt.tradeUpTo100InstallmentsPerLot}</span>
      )}
      <Button
        size="sm"
        onClick={begin}
        disabled={tooMany}
        aria-describedby={tooMany ? limitId : undefined}
      >
        <DollarSign aria-hidden="true" />
        {copyPt.receive}
      </Button>
      {tooMany && (
        <span id={limitId} className="text-caption">
          {formatMessage(copyPt.formatPayUpToCharges, MAX_PAYMENT_INSTALLMENTS)}
        </span>
      )}
    </FloatingToolbar>
  );
}

export function InstallmentsPagination({
  data,
  filters,
  setPage,
  setPageSize,
}: Pick<ReturnType<typeof useInstallments>, "data" | "setPage" | "setPageSize"> & {
  filters: Pick<InstallmentFilters, "status" | "page" | "pageSize"> &
    Partial<Pick<InstallmentFilters, "situations">>;
}): ReactElement {
  const grouped = filters.status === "vencidas" || (filters.situations?.length ?? 0) > 0;
  return (
    <TablePagination
      className={grouped ? "bg-transparent" : undefined}
      itemLabel={
        grouped
          ? { singular: "pagador", plural: "pagadores" }
          : { singular: "parcela", plural: "parcelas" }
      }
      {...tablePaginationPropsFor(
        {
          page: filters.page,
          pageSize: grouped ? financeOverduePaginationPolicy.defaultPageSize : filters.pageSize,
          ...(grouped
            ? {}
            : { pageSizeOptions: financeInstallmentsPaginationPolicy.pageSizeOptions }),
          setPage,
          setPageSize,
        },
        data,
      )}
    />
  );
}

type InstallmentsPageState = ReturnType<typeof useInstallments>;
type TableData = Pick<ComponentProps<typeof InstallmentsTable>, "rows" | "groups">;

/** The name of the payer the list is filtered by: every row of such a list is theirs. */
function payerNameOf(data: InstallmentsPageState["data"]): string | undefined {
  const { rows, groups } = tableData(data);
  return (groups?.[0] ?? rows?.[0])?.payer.name;
}

function tableData(data: InstallmentsPageState["data"]): TableData {
  if (!data) return {};
  if (data.view === "all" || data.view === "paid") return { rows: data.rows };
  return { groups: data.groups };
}

function InstallmentsTableFooter({
  state,
  toolbar,
}: {
  state: InstallmentsPageState;
  toolbar: ReactElement | null;
}): ReactElement {
  return (
    <div className="relative">
      <p role="status" className="sr-only">
        {state.query.isFetching ? copyPt.refreshingReceptibles : ""}
      </p>
      <InstallmentsPagination
        data={state.data}
        filters={state.filters}
        setPage={state.setPage}
        setPageSize={state.setPageSize}
      />
      {toolbar}
    </div>
  );
}

function InstallmentsTableContent({
  state,
  toolbar,
  onRowClick,
}: {
  state: InstallmentsPageState;
  toolbar: ReactElement | null;
  onRowClick: (row: FinanceInstallmentRow) => void;
}): ReactElement {
  const { data, filters, query } = state;
  const situations = filters.status === "vencidas" ? (["OVERDUE"] as const) : filters.situations;
  return (
    <InstallmentsTable
      // Another search or filter starts unscrolled, with the names in view.
      key={JSON.stringify({ ...filters, page: undefined, pageSize: undefined })}
      {...tableData(data)}
      situations={situations}
      onRowClick={onRowClick}
      error={query.isError}
      filtered={hasInstallmentFilters(filters)}
      showGroupedSearchGuidance={filters.situations.length > 0 && filters.search.trim() !== ""}
      showOverdueSearchGuidance={filters.status === "vencidas" && filters.search.trim() !== ""}
      updating={query.isFetching}
      footer={<InstallmentsTableFooter state={state} toolbar={toolbar} />}
      onRetry={() => {
        void query.refetch();
      }}
    />
  );
}

function InstallmentsTableFrame({
  state,
  beginPayment,
  toolbar,
}: {
  state: InstallmentsPageState;
  beginPayment: (rows: FinanceInstallmentRow[]) => void;
  toolbar: ReactElement | null;
}): ReactElement {
  const router = useRouter();
  const openStudentFinance = (row: FinanceInstallmentRow): void => {
    const studentId = row.beneficiaries[0]?.studentId;
    if (!studentId) return;
    const back = `${globalThis.location.pathname}${globalThis.location.search}`;
    router.push(financeLink(studentId, { cobranca: row.installmentId, voltar: back }));
  };
  return (
    <DataTablePage
      title={copyPt.receivables}
      controls={
        <div className="flex flex-wrap items-center gap-2">
          <InstallmentsControls
            search={state.filters.search}
            filters={state.filters}
            payerName={payerNameOf(state.data)}
            onSearch={state.setSearch}
            onFilters={state.setFilters}
          />
          {installmentColumnMode(
            state.filters.status === "vencidas" ? ["OVERDUE"] : state.filters.situations,
          ) !== "paid" && (
            <Button size="sm" data-register-payment onClick={() => beginPayment([])}>
              <DollarSign aria-hidden="true" />
              {copyPt.receive}
            </Button>
          )}
        </div>
      }
    >
      <InstallmentsTableContent state={state} toolbar={toolbar} onRowClick={openStudentFinance} />
    </DataTablePage>
  );
}

/** Always on the page, unlike the row or the selection bar a payment may have started from. */
function paymentButton(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[data-register-payment]");
}

function PaymentEntryDialog({ entry }: { entry: EntrySession }): ReactElement | null {
  return entry.session === null ? null : (
    <PaymentDialog
      key={entry.session.id}
      repeat
      focusAfter={paymentButton}
      rows={entry.session.rows}
      open={entry.open}
      onOpenChange={entry.setOpen}
      onRegistered={entry.complete}
    />
  );
}

export function InstallmentsPage({
  initial,
}: {
  initial?: InitialInstallmentsData | undefined;
}): ReactElement {
  const state = useInstallments(initial);
  const [rows, setRows] = useState<FinanceInstallmentRow[]>([]);
  const [paymentRow, setPaymentRow] = useState<FinanceInstallmentRow | null>(null);
  const [proofRow, setProofRow] = useState<FinanceInstallmentRow | null>(null);
  const [treatmentIds, setTreatmentIds] = useState<string[] | null>(null);
  const [treatmentRegistered, setTreatmentRegistered] = useState(false);
  useEffect(() => setRows([]), [state.filters.studentId]);
  const entry = useEntrySession(() => setRows([]));
  const mode = installmentColumnMode(
    state.filters.status === "vencidas" ? ["OVERDUE"] : state.filters.situations,
  );
  useEffect(() => {
    if (mode === "paid" || mode === "waived") setRows([]);
  }, [mode]);
  const visible =
    state.data?.view === "overdue" || state.data?.view === "grouped"
      ? state.data.groups.flatMap((group) => group.rows)
      : (state.data?.rows ?? []);
  const toolbar =
    mode === "paid" || mode === "waived"
      ? null
      : selectionToolbar({
          rows,
          visible,
          entry,
          paymentRow,
          treatmentIds,
          setRows,
          setTreatmentIds,
          setTreatmentRegistered,
        });
  return (
    <InstallmentsPageView
      {...{
        state,
        rows,
        visible,
        toolbar,
        entry,
        paymentRow,
        proofRow,
        setProofRow,
        setPaymentRow,
        setRows,
        treatmentIds,
        setTreatmentIds,
        treatmentRegistered,
        setTreatmentRegistered,
      }}
    />
  );
}

type InstallmentsPageViewProps = InstallmentDialogsProps & {
  state: InstallmentsPageState;
  rows: FinanceInstallmentRow[];
  visible: FinanceInstallmentRow[];
  toolbar: ReactElement | null;
  entry: EntrySession;
  proofRow: FinanceInstallmentRow | null;
  setProofRow: Dispatch<SetStateAction<FinanceInstallmentRow | null>>;
};

function InstallmentsPageView(props: InstallmentsPageViewProps): ReactElement {
  const {
    state,
    rows,
    visible,
    toolbar,
    entry,
    setRows,
    setPaymentRow,
    proofRow,
    setProofRow,
    setTreatmentIds,
    setTreatmentRegistered,
  } = props;
  return (
    <InstallmentActionsContext.Provider
      value={{
        receive: (row) => {
          setPaymentRow(row);
        },
        negotiate: (row) => {
          setTreatmentRegistered(false);
          setTreatmentIds([row.installmentId]);
        },
        viewProof: (row) => setProofRow(row),
      }}
    >
      <PaymentSelectionContext.Provider
        value={{
          rows,
          visible,
          toggle: (row) => setRows((current) => toggleSelected(current, row)),
          toggleVisible: () => setRows((current) => toggleVisibleSelection(current, visible)),
        }}
      >
        <InstallmentsTableFrame state={state} beginPayment={entry.begin} toolbar={toolbar} />
        <PaymentEntryDialog entry={entry} />
        <InstallmentDialogs {...props} />
        {proofRow && (
          <InstallmentProofDialog
            installmentId={proofRow.installmentId}
            payerName={proofRow.payer.name}
            onClose={() => setProofRow(null)}
          />
        )}
      </PaymentSelectionContext.Provider>
    </InstallmentActionsContext.Provider>
  );
}

function selectionToolbar({
  rows,
  visible,
  entry,
  paymentRow,
  treatmentIds,
  setRows,
  setTreatmentIds,
  setTreatmentRegistered,
}: {
  rows: FinanceInstallmentRow[];
  visible: FinanceInstallmentRow[];
  entry: EntrySession;
  paymentRow: FinanceInstallmentRow | null;
  treatmentIds: string[] | null;
  setRows: Dispatch<SetStateAction<FinanceInstallmentRow[]>>;
  setTreatmentIds: Dispatch<SetStateAction<string[] | null>>;
  setTreatmentRegistered: Dispatch<SetStateAction<boolean>>;
}): ReactElement | null {
  if (rows.length === 0 || entry.open || paymentRow || treatmentIds) return null;
  const negotiable = rows.filter((row) => isNegotiableInstallment(row));
  const outside = rows.filter(
    (row) => !visible.some((item) => item.installmentId === row.installmentId),
  ).length;
  return (
    <SelectionToolbar
      count={rows.length}
      negotiable={negotiable.length}
      outside={outside}
      clear={() => setRows([])}
      begin={() => entry.begin(rows)}
      negotiate={() => {
        setTreatmentRegistered(false);
        setTreatmentIds(negotiable.map((row) => row.installmentId));
      }}
    />
  );
}

type InstallmentDialogsProps = {
  paymentRow: FinanceInstallmentRow | null;
  setPaymentRow: Dispatch<SetStateAction<FinanceInstallmentRow | null>>;
  setRows: Dispatch<SetStateAction<FinanceInstallmentRow[]>>;
  treatmentIds: string[] | null;
  setTreatmentIds: Dispatch<SetStateAction<string[] | null>>;
  treatmentRegistered: boolean;
  setTreatmentRegistered: Dispatch<SetStateAction<boolean>>;
};

function InstallmentDialogs(props: InstallmentDialogsProps): ReactElement {
  const { paymentRow, treatmentIds, treatmentRegistered } = props;
  return (
    <>
      {paymentRow && <InstallmentRowPayment {...props} paymentRow={paymentRow} />}
      {treatmentRegistered && (
        <p role="status" className="px-6 pt-2 text-caption text-success">
          {copyPt.followUpRecorded}
        </p>
      )}
      {treatmentIds && <InstallmentTreatmentDialog {...props} treatmentIds={treatmentIds} />}
    </>
  );
}

/** One charge is received as on the student page; one of nobody has no page to follow. */
function InstallmentRowPayment({
  paymentRow,
  setPaymentRow,
  setRows,
}: InstallmentDialogsProps & { paymentRow: FinanceInstallmentRow }): ReactElement {
  const announcePayment = useAnnouncePayment();
  const { installmentId, beneficiaries } = paymentRow;
  const close = useCallback(() => setPaymentRow(null), [setPaymentRow]);
  const received = (): void => {
    setRows((current) => current.filter((row) => row.installmentId !== installmentId));
    close();
  };
  const [student] = beneficiaries;
  if (student)
    return (
      <ReceiveSheet
        charge={{ id: installmentId, studentId: student.studentId, studentName: student.fullName }}
        focusAfter={paymentButton}
        key={installmentId}
        onClose={close}
        onReceived={received}
      />
    );
  return (
    <PaymentDialog
      key={installmentId}
      rows={[paymentRow]}
      open
      focusAfter={paymentButton}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      onRegistered={(payment) => {
        received();
        void announcePayment(payment);
      }}
    />
  );
}

function InstallmentTreatmentDialog({
  treatmentIds,
  setTreatmentIds,
  setRows,
  setTreatmentRegistered,
}: InstallmentDialogsProps & { treatmentIds: string[] }): ReactElement {
  return (
    <TreatmentDialog
      initialIds={treatmentIds}
      onClose={() => setTreatmentIds(null)}
      onConfirmed={() => {
        setRows((current) => current.filter((row) => !treatmentIds.includes(row.installmentId)));
        setTreatmentRegistered(true);
      }}
    />
  );
}
