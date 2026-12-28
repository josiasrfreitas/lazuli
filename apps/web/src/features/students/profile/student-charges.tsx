"use client";
import { useState, type ReactElement, type ReactNode } from "react";
import {
  CircleCheck,
  Ellipsis,
  FileX2,
  Handshake,
  Plus,
  RotateCcw,
  SearchX,
  Tags,
  TrendingDown,
  type LucideIcon,
} from "lucide-react";
import {
  Button,
  DataTable,
  EmptyState,
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
  TableFilters,
  ToastAlert,
  useArrival,
  type DataTableState,
  type TablePaginationConfig,
} from "@lazuli/ui";
import { FINANCE_INSTALLMENTS_PAGE_SIZE, orderKindSchema } from "@lazuli/validators";
import type { InstallmentSituation } from "~/features/installments/column-policy";
import { INSTALLMENT_STATUSES, INSTALLMENT_STATUS_LABELS } from "~/features/installments/filters";
import copyPt from "../../../i18n/pt";
import { chargeColumns, type ChargeHandlers, type FinanceRow } from "./charge-columns";
import { contractsByOrder } from "./charge-rules";
import { ContractPicker, type StudentContracts } from "./contract-line";
import { ContractTerminationDialog } from "./contract-termination-dialog";
import { contractTerm, termsById, visibleFinanceContracts } from "./finance-contracts";
import { scopedBooks, type ChargeOrigin, type StudentFinanceState } from "./finance-logic";
import type { StudentContract } from "./student-contracts-model";
import { UnchargedBooks, type PlannedBook, type StudentBooks } from "./uncharged-books";
import styles from "./student-charges.module.css";

export const NEW_CHARGE_ID = "student-new-charge";

export type ChargeActions = {
  onNewCharge: () => void;
  onNegotiate: (ids: string[]) => void;
  onReversePayment: () => void;
  onManageContract: (contractId: string) => void;
};

const ORIGIN_LABELS: Record<ChargeOrigin, string> = {
  TUITION: copyPt.tuitionPayment,
  ENROLLMENT_FEE: copyPt.enrollmentFee,
  MATERIAL: copyPt.book,
  OTHER: copyPt.chargeAdHoc,
};

/** Without one contract chosen, two of them can each have their "parcela 4 de 12". */
function termsIn(
  { contractId }: StudentFinanceState,
  { contracts }: StudentContracts,
): ReturnType<typeof termsById> | null {
  return !contractId && contracts.length > 1 ? termsById(contracts) : null;
}

/** Every charge of the student in one table: tuition, fees, books and ad hoc ones. */
export function StudentCharges({
  state,
  contracts,
  actions,
  onCharge,
  onRemovePlanned,
  ...rowActions
}: {
  state: StudentFinanceState;
  contracts: StudentContracts;
  actions: ChargeActions;
  onCharge: (book: PlannedBook) => void;
  onRemovePlanned: (book: PlannedBook) => void;
} & Pick<ChargeHandlers, "onEdit" | "onRemove" | "onReceipt">): ReactElement {
  const { data } = state;
  const ready = Boolean(data);
  const arrival = useArrival(ready);
  const books = scopedBooks(state);
  const filtered = state.situations.length + state.origins.length > 0;
  const empty = data?.total === 0 && !filtered;
  const terms = termsIn(state, contracts);
  return (
    <section className={styles.charges} aria-labelledby="student-charges-heading">
      <ChargesHeader
        empty={empty}
        tools={
          <>
            <ContractPicker {...contracts} />
            {!empty && <ChargeFilters state={state} />}
            <OtherActions state={state} actions={actions} />
            <Button id={NEW_CHARGE_ID} size="sm" variant="secondary" onClick={actions.onNewCharge}>
              <Plus aria-hidden="true" /> {copyPt.newCharge}
            </Button>
          </>
        }
      />
      <div className={`${styles.charges} ${arrival ?? ""}`}>
        {state.books.isError && (
          <ToastAlert variant="destructive">
            {copyPt.failedToLoadBooks}{" "}
            <Button variant="link" onClick={() => void state.books.refetch()}>
              {copyPt.tryAgain2}
            </Button>
          </ToastAlert>
        )}
        {ready && books && !filtered && (
          <UnchargedBooks {...{ books, terms, onCharge, onRemovePlanned }} />
        )}
        {!empty && (
          <ChargesTable
            state={state}
            handlers={{
              ...rowHandlers({ state, books, terms, contracts: contracts.contracts }),
              ...rowActions,
              onReceive: state.setPayment,
              onNegotiate: (row) => actions.onNegotiate([row.installmentId]),
            }}
          />
        )}
      </div>
    </section>
  );
}

export function ChargesTable({
  state,
  handlers,
}: {
  state: StudentFinanceState;
  handlers: ChargeHandlers;
}): ReactElement {
  const { query } = state;
  const table = tableState(state);
  // Nothing to compare in columns, and an empty grid would still slide sideways on a phone.
  if (table.kind === "noResults")
    return (
      <EmptyState
        className="rounded-lg border border-border bg-card"
        icon={<SearchX />}
        title={copyPt.noResultsFound}
        description={copyPt.adjustTheSearchOrFilters}
      />
    );
  return (
    <DataTable<FinanceRow>
      label={copyPt.studentsCollections}
      columns={chargeColumns(handlers)}
      state={table}
      onRetry={() => void query.refetch()}
      errorTitle={copyPt.couldNotLoadCharges}
      empty={{
        title: copyPt.noChargesLinked,
        description: copyPt.tuitionMaterialsOtherChargesStudentWillAppearHere,
      }}
      loadingLines={2}
      updating={query.isFetching && !query.isPending}
      pagination={pagination(state)}
    />
  );
}

function rowHandlers({
  state,
  books,
  terms,
  contracts,
}: {
  state: StudentFinanceState;
  books: StudentBooks | undefined;
  terms: ReadonlyMap<string, string> | null;
  contracts: readonly StudentContract[];
}): Pick<ChargeHandlers, "priorityId" | "contractOf" | "termOf" | "bookInUse"> {
  const orders = contractsByOrder(contracts);
  const inUse = new Set(books?.groups.filter((group) => group.inUse).map((group) => group.orderId));
  return {
    priorityId: priorityCharge(state),
    contractOf: (row) => orders.get(row.orderId) ?? state.contractId,
    termOf: (row) => terms?.get(row.orderId),
    bookInUse: (row) => inUse.has(row.orderId),
  };
}

/** The oldest open charge, known only while the table is on the page that starts with it. */
function priorityCharge({ data, page }: StudentFinanceState): string | undefined {
  if (!data || page !== 1) return undefined;
  return data.rows
    .filter((row) => row.collectibleBalanceCents > 0)
    .toSorted((left, right) => left.dueDate.localeCompare(right.dueDate))
    .at(0)?.installmentId;
}

export function ChargesHeader({
  empty = false,
  tools,
}: {
  empty?: boolean;
  tools?: ReactNode;
}): ReactElement {
  return (
    <div className={styles.header}>
      <div>
        <h2 id="student-charges-heading" tabIndex={-1} className="outline-none">
          {copyPt.charges}
        </h2>
        <p>{empty ? copyPt.noChargesYet : copyPt.chargesInOneTable}</p>
      </div>
      {tools && <div className={styles.tools}>{tools}</div>}
    </div>
  );
}

type Filters = {
  origins: ChargeOrigin[];
  setOrigins: (next: string[]) => void;
  situations: InstallmentSituation[];
  setSituations: (next: string[]) => void;
};

export function ChargeFilters({ state }: { state: Filters }): ReactElement {
  return (
    <TableFilters
      fields={[
        {
          id: "origins",
          label: copyPt.type,
          kind: "options",
          icon: Tags,
          promoted: true,
          options: orderKindSchema.options.map((id) => ({ id, label: ORIGIN_LABELS[id] })),
          selected: state.origins,
          onChange: state.setOrigins,
          onClear: () => state.setOrigins([]),
        },
        {
          id: "situations",
          label: copyPt.status,
          kind: "options",
          icon: CircleCheck,
          promoted: true,
          options: INSTALLMENT_STATUSES.map((id) => ({ id, label: INSTALLMENT_STATUS_LABELS[id] })),
          selected: state.situations,
          onChange: state.setSituations,
          onClear: () => state.setSituations([]),
        },
      ]}
      onClearAll={() => {
        state.setOrigins([]);
        state.setSituations([]);
      }}
    />
  );
}

function OtherActions({
  state,
  actions,
}: {
  state: StudentFinanceState;
  actions: ChargeActions;
}): ReactElement | null {
  const [ending, setEnding] = useState<string | null>(null);
  const { data } = state.summary;
  const items = data
    ? actionItems(data, {
        actions: { ...actions, onEndContract: setEnding },
        contractId: state.contractId,
      })
    : [];
  return (
    <>
      <Popover>
        <PopoverTrigger render={<Button variant="ghost" size="sm" disabled={items.length === 0} />}>
          <Ellipsis aria-hidden="true" /> {copyPt.otherActions}
        </PopoverTrigger>
        <PopoverContent align="end" size="menu">
          <div className="grid min-w-64 gap-0.5">
            {items.map(({ key, label, icon: Icon, run }) => (
              <PopoverClose
                key={key}
                className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-control text-popover-foreground outline-none transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:shadow-focus [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
                onClick={run}
              >
                <Icon aria-hidden="true" /> {label}
              </PopoverClose>
            ))}
          </div>
        </PopoverContent>
      </Popover>
      {ending && <ContractTerminationDialog contractId={ending} onClose={() => setEnding(null)} />}
    </>
  );
}

type ActionItem = { key: string; label: string; icon: LucideIcon; run: () => void };

function actionItems(
  summary: NonNullable<StudentFinanceState["summary"]["data"]>,
  {
    actions,
    contractId,
  }: {
    actions: ChargeActions & { onEndContract: (contractId: string) => void };
    contractId: string | undefined;
  },
): ActionItem[] {
  const contracts = contractId
    ? summary.contracts.filter((contract) => contract.id === contractId)
    : visibleFinanceContracts(summary);
  const items: (ActionItem | false)[] = [
    // Only overdue charges can be negotiated; without one the form would open empty.
    summary.overdueCount > 0 && {
      key: "negotiate",
      label: copyPt.negotiateInstallments,
      icon: Handshake,
      run: () => actions.onNegotiate([]),
    },
    summary.installmentCount > 0 && {
      key: "reverse",
      label: copyPt.cancelReversePayment,
      icon: RotateCcw,
      run: actions.onReversePayment,
    },
    ...contracts.flatMap((contract) => {
      // Named whenever the list spans contracts, so this never acts on an unnamed one.
      const term = contractId ? null : contractTerm(contract);
      const suffix = term ? ` · ${term}` : "";
      return [
        {
          key: `reduce-${contract.id}`,
          label: `${copyPt.reduceMonthly}${suffix}`,
          icon: TrendingDown,
          run: () => actions.onManageContract(contract.id),
        },
        {
          key: `end-${contract.id}`,
          label: `${copyPt.terminationTitle}${suffix}`,
          icon: FileX2,
          run: () => actions.onEndContract(contract.id),
        },
      ];
    }),
  ];
  return items.filter((item): item is ActionItem => Boolean(item));
}

function tableState({ query, data }: StudentFinanceState): DataTableState<FinanceRow> {
  if (query.isError) return { kind: "error" };
  if (!data) return { kind: "loading" };
  const rows = data.rows.map((row) => ({ ...row, id: row.installmentId }));
  return rows.length > 0 ? { kind: "data", rows } : { kind: "noResults" };
}

function pagination({ data, page, setPage }: StudentFinanceState): TablePaginationConfig {
  const common = {
    page,
    pageSize: FINANCE_INSTALLMENTS_PAGE_SIZE,
    onPageChange: setPage,
    itemLabel: { singular: copyPt.charge2, plural: copyPt.charges2 },
  };
  return data
    ? { ...common, pageCount: Math.max(1, data.pageCount), totalItems: data.total }
    : { ...common, loading: true };
}
