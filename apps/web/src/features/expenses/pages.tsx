"use client";
import { useSyncExternalStore, type ReactElement } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { RouterOutputs } from "@lazuli/api";
import {
  DataTablePage,
  DataTable,
  type DataTableColumn,
  type TablePaginationConfig,
  type DataTableState,
} from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { formatBRLFromCents, formatDateOnlyBR, toDateOnlySaoPaulo } from "~/lib/format";
import { financeInstallmentsPaginationPolicy as pagination } from "@lazuli/validators";
import { ExpenseListControls } from "./list-controls";
import { useExpenseFilters, type ExpenseFilters } from "./list-filters";

type Expense = RouterOutputs["finance"]["expenses"]["rows"][number];
type Payable = RouterOutputs["finance"]["payables"]["rows"][number];
const supplierColumn: DataTableColumn<Expense | Payable> = {
  id: "supplier",
  header: "Fornecedor",
  cell: (row) => row.supplier,
};
const reasonColumn: DataTableColumn<Expense | Payable> = {
  id: "reason",
  header: "Motivo",
  cell: (row) => row.reason,
};
const amountColumn: DataTableColumn<Expense | Payable> = {
  id: "amount",
  header: "Valor",
  numeric: true,
  width: "narrow",
  cell: (row) => formatBRLFromCents(row.amountCents),
};
const expenseColumns: DataTableColumn<Expense>[] = [
  supplierColumn,
  reasonColumn,
  amountColumn,
  {
    id: "competence",
    header: "Competência",
    cell: (row) => formatDateOnlyBR(row.competence).slice("DD/".length),
  },
  {
    id: "created",
    header: "Data de cadastro",
    cell: (row) => formatDateOnlyBR(toDateOnlySaoPaulo(new Date(row.createdAt))),
  },
];
const dueColumn: DataTableColumn<Payable> = {
  id: "due",
  header: "Vencimento",
  width: "narrow",
  cell: (row) => formatDateOnlyBR(row.dueDate),
};
const openColumn: DataTableColumn<Payable> = {
  id: "open",
  header: "Saldo em aberto",
  numeric: true,
  cell: (row) => formatBRLFromCents(row.openCents),
};
const payableColumns = [dueColumn, supplierColumn, reasonColumn, amountColumn, openColumn];
const purchaseColumns: DataTableColumn<Payable>[] = [
  dueColumn,
  amountColumn,
  { ...openColumn, header: "Em aberto", width: "narrow" },
];

const compactQuery = "(max-width: 639px)";
function subscribeCompact(update: () => void): () => void {
  const media = window.matchMedia(compactQuery);
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}
function useCompactColumns(): boolean {
  return useSyncExternalStore(
    subscribeCompact,
    () => window.matchMedia(compactQuery).matches,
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
    header: "Parcela",
    cell: (row) => (
      <>
        {purchaseLabel(row)}
        <span className="block text-caption text-muted-foreground">
          Vence em {formatDateOnlyBR(row.dueDate)}
        </span>
      </>
    ),
  },
  {
    ...openColumn,
    header: "Em aberto",
    width: "standard",
    cell: (row) => (
      <>
        {formatBRLFromCents(row.openCents)}
        <span className="block text-caption text-muted-foreground">
          de {formatBRLFromCents(row.amountCents)}
        </span>
      </>
    ),
  },
];

function compactExpenses(action: DataTableColumn<Expense>): DataTableColumn<Expense>[] {
  return [
    {
      id: "purchase",
      header: "Despesa",
      cell: (row) => (
        <>
          {purchaseLabel(row)}
          <span className="block text-caption text-muted-foreground">
            Competência {formatDateOnlyBR(row.competence).slice("DD/".length)}
          </span>
          <span className="block text-caption text-muted-foreground">
            Cadastro {formatDateOnlyBR(toDateOnlySaoPaulo(new Date(row.createdAt)))}
          </span>
        </>
      ),
    },
    {
      ...amountColumn,
      width: "standard",
      cell: (row) => (
        <>
          {formatBRLFromCents(row.amountCents)}
          <span className="block">{action.cell(row)}</span>
        </>
      ),
    },
  ];
}

function tableState<Row>(
  rows: Row[] | undefined,
  failed: boolean,
  filtered: boolean,
): DataTableState<Row> {
  if (failed) return { kind: "error" };
  if (!rows) return { kind: "loading" };
  if (rows.length) return { kind: "data", rows };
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
    header: "Ações",
    cell: (row) => (
      <Link
        className="text-interactive underline"
        href={{
          pathname: "/parcelas-a-pagar",
          query: { despesa: row.id, ...(origin && { origem: origin }) },
        }}
      >
        Ver parcelas
      </Link>
    ),
  };
  return (
    <DataTablePage
      title="Despesas"
      controls={<ExpenseListControls filters={filters} compact={compact} />}
    >
      <DataTable
        columns={compact ? compactExpenses(actions) : [...expenseColumns, actions]}
        label="Despesas"
        {...(!list.isError && { pagination: tablePagination(filters, list.data) })}
        state={tableState(
          list.data?.rows,
          list.isError,
          Boolean(filters.common.supplier || filters.common.reason),
        )}
        updating={list.isFetching}
        errorTitle="Falha ao carregar despesas"
        empty={{
          title: "Nenhuma despesa cadastrada",
          description: "Use Nova despesa para lançar uma conta.",
        }}
        onRetry={() => void list.refetch()}
      />
    </DataTablePage>
  );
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
  const purchase = detail ? list.data?.rows[0] : undefined;
  const filtered =
    !detail &&
    Boolean(common.supplier || common.reason || dueFrom || dueTo || status === "quitadas");
  return (
    <DataTablePage
      title="Parcelas a pagar"
      controls={
        detail ? (
          <Link
            className="text-interactive underline"
            href={origin ? `/despesas?${origin}` : "/despesas"}
          >
            Voltar às despesas
          </Link>
        ) : (
          <ExpenseListControls filters={filters} compact={compact} payables />
        )
      }
      summary={
        purchase && (
          <span className="break-words">
            {purchase.supplier} · {purchase.reason} · Competência{" "}
            {formatDateOnlyBR(purchase.competence).slice("DD/".length)}
          </span>
        )
      }
    >
      <DataTable
        columns={detail ? purchaseColumns : compact ? compactPayables : payableColumns}
        label="Parcelas a pagar"
        state={tableState(list.data?.rows, list.isError, filtered)}
        {...(!list.isError && { pagination: tablePagination(filters, list.data) })}
        updating={list.isFetching}
        errorTitle="Falha ao carregar parcelas"
        empty={{
          title:
            !detail && status === "abertas"
              ? "Nenhuma parcela em aberto"
              : "Nenhuma parcela encontrada",
          description: "Os vencimentos das despesas aparecem aqui.",
        }}
        onRetry={() => void list.refetch()}
      />
    </DataTablePage>
  );
}
