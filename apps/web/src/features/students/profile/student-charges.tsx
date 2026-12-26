"use client";
import { useState, type ReactElement, type ReactNode } from "react";
import {
  BookPlus,
  CalendarCog,
  CircleCheck,
  Ellipsis,
  FileX2,
  Handshake,
  RotateCcw,
  SlidersHorizontal,
  TrendingDown,
  type LucideIcon,
} from "lucide-react";
import {
  Button,
  DataTable,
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
import { FINANCE_INSTALLMENTS_PAGE_SIZE } from "@lazuli/validators";
import type { InstallmentSituation } from "~/features/installments/column-policy";
import { INSTALLMENT_STATUSES, INSTALLMENT_STATUS_LABELS } from "~/features/installments/filters";
import copyPt from "../../../i18n/pt";
import type { CancelMaterialTarget } from "./cancel-material-dialog";
import { ContractTerminationDialog } from "./contract-termination-dialog";
import { chargeColumns, type ChargeHandlers } from "./charge-columns";
import type { FinanceRow } from "./finance-columns";
import { contractTerm, termsByOrder, visibleFinanceContracts } from "./finance-contracts";
import { scopedBooks, type StudentFinanceState } from "./finance-logic";
import {
  BookGroupsLoading,
  openRows,
  StudentBookGroups,
  type PlannedBook,
  type StudentBooks,
} from "./student-book-groups";
import styles from "./student-charges.module.css";

export const CHARGE_ACTIONS_ID = "student-finance-actions";

export type ChargeActions = {
  /** Absent without a contract in force: a book is sold inside one. */
  onSell: (() => void) | undefined;
  onNegotiate: (ids: string[]) => void;
  onReversePayment: () => void;
  onManageContract: (contractId: string) => void;
  onEditTerms: (contractId: string) => void;
  onRestructure: (contractId: string) => void;
};

type BookListProps = {
  opened: ReadonlySet<string>;
  highlighted: boolean;
  onToggle: (orderId: string) => void;
  onCharge: (book: PlannedBook) => void;
  onRemovePlanned: (book: PlannedBook) => void;
  onCancelMaterial: (target: CancelMaterialTarget) => void;
};

/** The student's charges: books grouped on top, everything else in the paginated table. */
export function StudentCharges({
  state,
  actions,
  onReceipt,
  ...list
}: BookListProps & {
  state: StudentFinanceState;
  actions: ChargeActions;
  onReceipt: ChargeHandlers["onReceipt"];
}): ReactElement {
  const books = scopedBooks(state);
  const ready = Boolean(books && state.data);
  const arrival = useArrival(ready);
  const handlers: ChargeHandlers = {
    priorityId: priorityCharge(state),
    onReceive: state.setPayment,
    onNegotiate: (row) => actions.onNegotiate([row.installmentId]),
    onReceipt,
    // Without one contract chosen, two of them can each have their "parcela 4 de 12".
    contractTerms:
      state.contractId || !state.summary.data ? undefined : termsByOrder(state.summary.data),
  };
  const empty = ready && nothingCharged(state);
  return (
    <section className={styles.charges} aria-labelledby="student-charges-heading">
      <ChargesHeader
        empty={empty}
        tools={
          !empty && (
            <>
              <FinanceActions state={state} actions={actions} />
              <SituationFilter selected={state.situations} onChange={state.setSituations} />
            </>
          )
        }
      />
      <div className={`${styles.charges} ${arrival ?? ""}`}>
        <ChargedBooks {...list} {...{ state, handlers, ready }} />
        {!empty && <ChargesTable {...{ state, handlers, books, ready }} />}
      </div>
    </section>
  );
}

function ChargedBooks({
  state,
  handlers,
  ready,
  onCancelMaterial,
  ...list
}: BookListProps & {
  state: StudentFinanceState;
  handlers: ChargeHandlers;
  ready: boolean;
}): ReactElement | null {
  const { books, query, situations } = state;
  const shown = scopedBooks(state);
  if (shown && (ready || query.isError))
    return (
      <StudentBookGroups
        {...list}
        {...{ situations, handlers }}
        onCancel={onCancelMaterial}
        books={shown}
      />
    );
  if (books.isError)
    return (
      <ToastAlert variant="destructive">
        {copyPt.failedToLoadBooks}{" "}
        <Button variant="link" onClick={() => void books.refetch()}>
          {copyPt.tryAgain2}
        </Button>
      </ToastAlert>
    );
  return query.isError ? null : <BookGroupsLoading />;
}

function nothingCharged(state: StudentFinanceState): boolean {
  const { situations, data } = state;
  return situations.length === 0 && data?.total === 0 && !hasBooks(scopedBooks(state));
}

function hasBooks(books: StudentBooks | undefined): boolean {
  return Boolean(books && books.groups.length + books.planned.length > 0);
}

/** The oldest open charge, known only while the table is on the page that starts with it. */
function priorityCharge(state: StudentFinanceState): string | undefined {
  const { data, page } = state;
  const books = scopedBooks(state);
  if (!data || !books || page !== 1) return undefined;
  return [
    ...data.rows.filter((row) => row.collectibleBalanceCents > 0),
    ...books.groups.flatMap((group) => openRows(group)),
  ]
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
        <h2 id="student-charges-heading">{copyPt.charges}</h2>
        <p>{empty ? copyPt.noChargesYet : copyPt.booksGroupedAndBelowTheTuition}</p>
      </div>
      {tools && <div className={styles.tools}>{tools}</div>}
    </div>
  );
}

export function SituationFilter({
  selected,
  onChange,
}: {
  selected: InstallmentSituation[];
  onChange: (next: string[]) => void;
}): ReactElement {
  return (
    <TableFilters
      fields={[
        {
          id: "situations",
          label: copyPt.status,
          kind: "options",
          icon: CircleCheck,
          promoted: true,
          options: INSTALLMENT_STATUSES.map((id) => ({ id, label: INSTALLMENT_STATUS_LABELS[id] })),
          selected,
          onChange,
          onClear: () => onChange([]),
        },
      ]}
      onClearAll={() => onChange([])}
    />
  );
}

function FinanceActions({
  state,
  actions,
}: {
  state: StudentFinanceState;
  actions: ChargeActions;
}): ReactElement {
  const [ending, setEnding] = useState<string | null>(null);
  const items = state.summary.data
    ? actionItems(state.summary.data, {
        actions: { ...actions, onEndContract: setEnding },
        contractId: state.contractId,
      })
    : [];
  return (
    <>
      <Popover>
        <PopoverTrigger
          id={CHARGE_ACTIONS_ID}
          render={<Button variant="secondary" size="sm" disabled={items.length === 0} />}
        >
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
  // The hub's contract when one is chosen; otherwise the ones in force, as before periods.
  const contracts = contractId
    ? summary.contracts.filter((contract) => contract.id === contractId)
    : visibleFinanceContracts(summary);
  const items: (ActionItem | false | undefined)[] = [
    actions.onSell && {
      key: "sell",
      label: contractId ? copyPt.sellBookInContract : copyPt.sellBook,
      icon: BookPlus,
      run: actions.onSell,
    },
    // Only overdue charges can be negotiated; without one the form would open empty.
    summary.overdueCount > 0 && {
      key: "negotiate",
      label: copyPt.negotiateInstallments,
      icon: Handshake,
      run: () => actions.onNegotiate([]),
    },
    {
      key: "reverse",
      label: copyPt.cancelReversePayment,
      icon: RotateCcw,
      run: actions.onReversePayment,
    },
    // Installments and terms change on the hub's contract, past ones included.
    contractId !== undefined && {
      key: "restructure",
      label: copyPt.restructureContract,
      icon: CalendarCog,
      run: () => actions.onRestructure(contractId),
    },
    contractId !== undefined && {
      key: "terms",
      label: copyPt.editContractTerms,
      icon: SlidersHorizontal,
      run: () => actions.onEditTerms(contractId),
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
          label: `${copyPt.terminationMenu}${suffix}`,
          icon: FileX2,
          run: () => actions.onEndContract(contract.id),
        },
      ];
    }),
  ];
  return items.filter((item): item is ActionItem => Boolean(item));
}

function ChargesTable({
  state,
  handlers,
  books,
  ready,
}: {
  state: StudentFinanceState;
  handlers: ChargeHandlers;
  books: StudentBooks | undefined;
  ready: boolean;
}): ReactElement | null {
  const { situations } = state;
  // A filter that only books answer needs no empty table under them.
  const booksMatch = books?.groups.some((group) =>
    group.rows.some((row) => situations.length === 0 || situations.includes(row.status)),
  );
  if (ready && state.data?.total === 0 && (booksMatch || situations.length === 0)) return null;
  return (
    <DataTable<FinanceRow>
      label={copyPt.studentsCollections}
      columns={chargeColumns(handlers, { situations })}
      state={tableState(state, ready)}
      onRetry={() => void state.query.refetch()}
      errorTitle={copyPt.couldNotLoadCharges}
      empty={{
        title: copyPt.noChargesLinked,
        description: copyPt.tuitionMaterialsOtherChargesStudentWillAppearHere,
      }}
      loadingLines={2}
      updating={state.query.isFetching && !state.query.isPending}
      pagination={pagination(state, ready)}
    />
  );
}

function tableState(state: StudentFinanceState, ready: boolean): DataTableState<FinanceRow> {
  if (state.query.isError) return { kind: "error" };
  if (!state.data || (!ready && !state.books.isError)) return { kind: "loading" };
  const rows = state.data.rows.map((row) => ({ ...row, id: row.installmentId }));
  return rows.length > 0 ? { kind: "data", rows } : { kind: "noResults" };
}

function pagination(state: StudentFinanceState, ready: boolean): TablePaginationConfig {
  const common = {
    page: state.page,
    pageSize: FINANCE_INSTALLMENTS_PAGE_SIZE,
    onPageChange: state.setPage,
    itemLabel: { singular: copyPt.charge2, plural: copyPt.charges2 },
  };
  return state.data && ready
    ? { ...common, pageCount: Math.max(1, state.data.pageCount), totalItems: state.data.total }
    : { ...common, loading: true };
}
