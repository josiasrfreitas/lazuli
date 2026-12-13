"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useState, useRef, useSyncExternalStore, type ReactElement, type RefObject } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { RouterOutputs } from "@lazuli/api";
import {
  Badge,
  type BadgeVariant,
  Button,
  Checkbox,
  DataTablePage,
  DataTable,
  type DataTableColumn,
  type TablePaginationConfig,
  type DataTableState,
} from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { formatBRLFromCents, formatDateOnlyBR, toDateOnlySaoPaulo } from "~/lib/format";
import { financeInstallmentsPaginationPolicy as pagination } from "@lazuli/validators";
import { ChangeRecurrenceDialog } from "./change-recurrence-dialog";
import { ExpenseListControls } from "./list-controls";
import { useExpenseFilters, type ExpenseFilters } from "./list-filters";

import { SupplierPaymentDialog, type Payable } from "./supplier-payment-dialog";
import { SupplierPaymentHistory } from "./supplier-payment-history";

type Expense = RouterOutputs["finance"]["expenses"]["rows"][number];

const supplierColumn: DataTableColumn<Expense | Payable> = {
  id: "supplier",
  header: copyPt.supplier,
  cell: (row) => row.supplier,
};
const reasonColumn: DataTableColumn<Expense | Payable> = {
  id: "reason",
  header: copyPt.reason,
  cell: (row) => row.reason,
};
const amountColumn: DataTableColumn<Expense | Payable> = {
  id: "amount",
  header: copyPt.amount,
  numeric: true,
  width: "narrow",
  cell: (row) => formatBRLFromCents(row.amountCents),
};
function expenseTerm(row: Expense): string {
  if (!row.recurrence) return formatDateOnlyBR(row.competence).slice("DD/".length);
  const { startsOn, endsOn } = row.recurrence;
  return (
    formatDateOnlyBR(startsOn) +
    (endsOn ? " a " + formatDateOnlyBR(endsOn) : " " + copyPt.bulletUntilCancel)
  );
}

function expenseAmount(row: Expense): string {
  return formatBRLFromCents(row.amountCents) + (row.recurrence ? " / mês" : "");
}

const expenseColumns: DataTableColumn<Expense>[] = [
  supplierColumn,
  reasonColumn,
  { ...amountColumn, cell: expenseAmount },
  {
    id: "competence",
    header: copyPt.competenceExtent,
    cell: expenseTerm,
  },
  {
    id: "created",
    header: copyPt.registration,
    cell: (row) => <ExpenseRegistration row={row} />,
  },
];
function ExpenseRegistration({ row }: { row: Expense }): ReactElement {
  return (
    <>
      {formatDateOnlyBR(toDateOnlySaoPaulo(new Date(row.createdAt)))}
      <span className="block text-muted-foreground">
        {copyPt.launchedBy} {row.author}
      </span>
    </>
  );
}
const dueColumn: DataTableColumn<Payable> = {
  id: "due",
  header: copyPt.dueDate,
  width: "narrow",
  cell: (row) => (
    <>
      {formatDateOnlyBR(row.dueDate)}
      <OccurrenceMonth row={row} />
    </>
  ),
};
function OccurrenceMonth({ row }: { row: Payable }): ReactElement | null {
  return row.recurring ? (
    <small className="block text-muted-foreground">
      {copyPt.billingPeriod} {formatDateOnlyBR(row.competence).slice("DD/".length)}
    </small>
  ) : null;
}
const openColumn: DataTableColumn<Payable> = {
  id: "open",
  header: copyPt.balanceOpen,
  numeric: true,
  cell: (row) => <Balance row={row} />,
};
function payableStatus(row: Payable): { label: string; variant: BadgeVariant } {
  if (row.openCents === 0) return { label: copyPt.paidFeminine, variant: "success" };
  const today = toDateOnlySaoPaulo(new Date());
  const partial = row.openCents < row.amountCents;
  if (row.dueDate < today)
    return {
      label: partial ? copyPt.partiallyPaidOverdue : copyPt.overdue,
      variant: "destructive",
    };
  if (partial) return { label: copyPt.partial, variant: "warning" };
  if (row.dueDate === today) return { label: copyPt.dueToday, variant: "warning" };
  return { label: copyPt.upcoming, variant: "neutral" };
}
function Balance({ row, nominal = false }: { row: Payable; nominal?: boolean }): ReactElement {
  const { label, variant } = payableStatus(row);
  return (
    <div className="grid justify-items-end gap-1">
      <span>{formatBRLFromCents(row.openCents)}</span>
      {nominal && (
        <span className="text-caption text-muted-foreground">
          {copyPt.of} {formatBRLFromCents(row.amountCents)}
        </span>
      )}
      <Badge variant={variant}>{label}</Badge>
      {row.hasPaymentHistory && <SupplierPaymentHistory row={row} />}
    </div>
  );
}

const payableColumns = [dueColumn, supplierColumn, reasonColumn, amountColumn, openColumn];
const purchaseColumns: DataTableColumn<Payable>[] = [
  dueColumn,
  amountColumn,
  { ...openColumn, header: copyPt.outstanding, width: "narrow" },
];

const compactQuery = "(max-width: 639px)";
function subscribeCompact(update: () => void): () => void {
  const media = globalThis.matchMedia(compactQuery);
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}
function useCompactColumns(): boolean {
  return useSyncExternalStore(
    subscribeCompact,
    () => globalThis.matchMedia(compactQuery).matches,
    () => false,
  );
}

function purchaseLabel(row: Expense | Payable): ReactElement {
  return (
    <>
      <span className="block break-words font-semibold">{row.supplier}</span>
      <span className="block break-words">{row.reason}</span>
    </>
  );
}

const compactPayables: DataTableColumn<Payable>[] = [
  {
    id: "payable",
    header: copyPt.installment,
    cell: (row) => (
      <>
        {purchaseLabel(row)}
        <span className="block text-caption text-muted-foreground">
          {copyPt.dueIn} {formatDateOnlyBR(row.dueDate)}
          <OccurrenceMonth row={row} />
        </span>
      </>
    ),
  },
  {
    ...openColumn,
    header: copyPt.outstanding,
    width: "standard",
    cell: (row) => <Balance row={row} nominal />,
  },
];

function compactExpenses(action: DataTableColumn<Expense>): DataTableColumn<Expense>[] {
  return [
    {
      id: "purchase",
      header: copyPt.expense,
      cell: (row) => (
        <>
          {purchaseLabel(row)}
          <span className="block text-caption text-muted-foreground">
            {row.recurrence ? copyPt.effectivePeriod : copyPt.billingPeriod} {expenseTerm(row)}
          </span>
          <span className="block text-caption text-muted-foreground">
            {copyPt.registration} <ExpenseRegistration row={row} />
          </span>
        </>
      ),
    },
    {
      ...amountColumn,
      width: "standard",
      cell: (row) => (
        <>
          {expenseAmount(row)}
          <span className="block">{action.cell(row)}</span>
        </>
      ),
    },
  ];
}

function tableState<Row>(
  rows: Row[] | undefined,
  { failed, filtered }: { failed: boolean; filtered: boolean },
): DataTableState<Row> {
  if (failed) return { kind: "error" };
  if (!rows) return { kind: "loading" };
  if (rows.length > 0) return { kind: "data", rows };
  return { kind: filtered ? "noResults" : "empty" };
}

function tablePagination(
  filters: ExpenseFilters,
  data: { page: number; pageCount: number; total: number } | undefined,
): TablePaginationConfig {
  const base = {
    page: data?.page ?? filters.common.page,
    pageSize: filters.common.pageSize,
    pageSizeOptions: pagination.pageSizeOptions,
    onPageChange: filters.setPage,
    onPageSizeChange: (size: number) => filters.setFilters({ tamanho: size }),
  };
  return data
    ? { ...base, pageCount: data.pageCount, totalItems: data.total }
    : { ...base, loading: true };
}

export function ExpensesPage(): ReactElement {
  const compact = useCompactColumns();
  const filters = useExpenseFilters();
  const origin = useSearchParams().toString();
  const list = trpc.finance.expenses.useQuery({ ...filters.common, sort: filters.expenseSort });
  const actions: DataTableColumn<Expense> = {
    id: "actions",
    header: copyPt.actions,
    cell: (row) => (
      <Link
        className="text-interactive underline"
        href={{
          pathname: "/parcelas-a-pagar",
          query: { despesa: row.id, ...(origin && { origem: origin }) },
        }}
      >
        {copyPt.seeInstallments}
      </Link>
    ),
  };
  return (
    <DataTablePage
      title={copyPt.expenses}
      controls={<ExpenseListControls filters={filters} compact={compact} />}
    >
      <DataTable
        columns={compact ? compactExpenses(actions) : [...expenseColumns, actions]}
        label={copyPt.expenses}
        {...(!list.isError && { pagination: tablePagination(filters, list.data) })}
        state={tableState(list.data?.rows, {
          failed: list.isError,
          filtered: Boolean(filters.common.supplier || filters.common.reason),
        })}
        updating={list.isFetching}
        errorTitle="Falha ao carregar despesas"
        empty={{
          title: copyPt.noExpensesEntered,
          description: copyPt.useNewExpenseToLaunchAnAccount,
        }}
        onRetry={() => void list.refetch()}
      />
    </DataTablePage>
  );
}
function selectablePayableColumns(
  baseColumns: DataTableColumn<Payable>[],
  {
    selected,
    onSelect,
  }: { selected: Payable[]; onSelect: (row: Payable, checked: boolean) => void },
): DataTableColumn<Payable>[] {
  const [first, ...rest] = baseColumns;
  return first
    ? [
        {
          ...first,
          cell: (row: Payable) => (
            <div className="flex items-center gap-2">
              {row.openCents > 0 && (
                <Checkbox
                  aria-label={formatMessage(
                    copyPt.formatSelectDue2,
                    row.supplier,
                    row.reason,
                    formatDateOnlyBR(row.dueDate),
                  )}
                  checked={selected.some((item) => item.id === row.id)}
                  disabled={selected.length > 0 && selected[0]?.supplierId !== row.supplierId}
                  onCheckedChange={(checked) => onSelect(row, checked === true)}
                />
              )}
              <div className="min-w-0">{first.cell(row)}</div>
            </div>
          ),
        },
        ...rest,
      ]
    : rest;
}

type PayablesView = {
  detail: boolean;
  origin: string | null;
  compact: boolean;
  filters: ExpenseFilters;
  purchase: Payable | undefined;
  selected: Payable[];
  successFocus: RefObject<HTMLSpanElement | null>;
};

function PayablesControls({
  detail,
  origin,
  compact,
  filters,
  purchase,
  selected,
  successFocus,
  clear,
  onSaved,
}: PayablesView & { clear: () => void; onSaved: (message: string) => void }): ReactElement {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {detail ? (
        <ExpenseDetailControls origin={origin} purchase={purchase} onSaved={onSaved} />
      ) : (
        <ExpenseListControls filters={filters} compact={compact} payables />
      )}
      {selected.length > 0 && (
        <Button type="button" size="sm" variant="ghost" onClick={clear}>
          {copyPt.clearSelection}
        </Button>
      )}
      <SupplierPaymentDialog
        rows={selected}
        successFocus={successFocus}
        onPaid={(total) =>
          onSaved(formatMessage(copyPt.formatPaymentOfRecorded, formatBRLFromCents(total)))
        }
        onConflict={onSaved}
      />
    </div>
  );
}

function PayablesSummary({
  selected,
  purchase,
  successFocus,
  notice,
}: Pick<PayablesView, "selected" | "purchase" | "successFocus"> & {
  notice: string;
}): ReactElement {
  return (
    <>
      <span role="status" tabIndex={-1} ref={successFocus}>
        {selected.length > 0
          ? `${selected[0]?.supplier} · ${selected.length} ${selected.length === 1 ? "parcela" : "parcelas"} · ${formatBRLFromCents(selected.reduce((sum, row) => sum + row.openCents, 0))}`
          : notice}
      </span>
      {purchase && selected.length === 0 && <ExpenseSummary purchase={purchase} />}
    </>
  );
}

function hasPayableFilters({ common, dueFrom, dueTo, status }: ExpenseFilters): boolean {
  return Boolean(common.supplier || common.reason || dueFrom || dueTo || status === "quitadas");
}

function payableColumnsFor(detail: boolean, compact: boolean): DataTableColumn<Payable>[] {
  if (detail) return purchaseColumns;
  return compact ? compactPayables : payableColumns;
}

export function PayablesPage(): ReactElement {
  const params = useSearchParams();
  const expenseId = params.get("despesa");
  const origin = params.get("origem");
  const compact = useCompactColumns();
  const filters = useExpenseFilters();
  const { common, dueFrom, dueTo, status, payableSort } = filters;
  const detail = expenseId !== null;
  const list = trpc.finance.payables.useQuery(
    detail
      ? { expenseId, page: common.page, pageSize: common.pageSize }
      : { ...common, dueFrom, dueTo, status, sort: payableSort },
  );
  const [selected, setSelected] = useState<Payable[]>([]);
  const [notice, setNotice] = useState("");
  const successFocus = useRef<HTMLSpanElement>(null);
  const columns = selectablePayableColumns(payableColumnsFor(detail, compact), {
    selected,
    onSelect: (row, checked) => {
      setNotice("");
      setSelected((prev) => (checked ? [...prev, row] : prev.filter((item) => item.id !== row.id)));
    },
  });
  const purchase = detail ? list.data?.rows[0] : undefined;
  const filtered = !detail && hasPayableFilters(filters);
  return (
    <DataTablePage
      title={copyPt.payables}
      controls={
        <PayablesControls
          detail={detail}
          origin={origin}
          compact={compact}
          filters={filters}
          purchase={purchase}
          selected={selected}
          successFocus={successFocus}
          clear={() => setSelected([])}
          onSaved={(message) => {
            setSelected([]);
            setNotice(message);
          }}
        />
      }
      summary={
        <PayablesSummary
          selected={selected}
          purchase={purchase}
          successFocus={successFocus}
          notice={notice}
        />
      }
    >
      <DataTable
        columns={columns}
        label={copyPt.payables}
        state={tableState(list.data?.rows, { failed: list.isError, filtered })}
        {...(!list.isError && { pagination: tablePagination(filters, list.data) })}
        updating={list.isFetching}
        errorTitle="Falha ao carregar parcelas"
        empty={{
          title:
            !detail && status === "abertas" ? copyPt.noOpenInstallment : copyPt.noInstallmentFound,
          description: copyPt.expenseDueDatesAppearHere,
        }}
        onRetry={() => void list.refetch()}
      />
    </DataTablePage>
  );
}

function ExpenseSummary({ purchase }: { purchase: Payable }): ReactElement {
  return (
    <span className="block break-words">
      {purchase.supplier} · {purchase.reason} ·{" "}
      {purchase.recurring
        ? copyPt.monthlyRecurrence
        : copyPt.billingPeriod + " " + formatDateOnlyBR(purchase.competence).slice("DD/".length)}
    </span>
  );
}

function ExpenseDetailControls({
  origin,
  purchase,
  onSaved,
}: {
  origin: string | null;
  purchase: Payable | undefined;
  onSaved: (message: string) => void;
}): ReactElement {
  return (
    <>
      <Link
        className="text-interactive underline"
        href={origin ? `/despesas?${origin}` : "/despesas"}
      >
        {copyPt.backToExpenses}
      </Link>
      {purchase?.recurring &&
        (["adjust", "end"] as const).map((action) => (
          <ChangeRecurrenceDialog
            key={purchase.expenseId + action}
            action={action}
            expenseId={purchase.expenseId}
            description={purchase.supplier + " · " + purchase.reason}
            onSaved={onSaved}
          />
        ))}
    </>
  );
}
