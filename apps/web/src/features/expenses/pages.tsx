"use client";
import type { ReactElement } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { RouterOutputs } from "@lazuli/api";
import { DataTablePage, DataTable, type DataTableColumn, type DataTableState } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { formatBRLFromCents, formatDateOnlyBR, toDateOnlySaoPaulo } from "~/lib/format";
import { NewExpenseDialog } from "./new-expense-dialog";

type Expense = RouterOutputs["finance"]["expenses"][number];
type Payable = RouterOutputs["finance"]["payables"][number];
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
  {
    id: "actions",
    header: "Ações",
    cell: (row) => (
      <Link className="text-interactive underline" href={`/parcelas-a-pagar?despesa=${row.id}`}>
        Ver parcelas
      </Link>
    ),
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

function tableState<Row>(rows: Row[] | undefined, failed: boolean): DataTableState<Row> {
  if (failed) return { kind: "error" };
  if (!rows) return { kind: "loading" };
  return rows.length > 0 ? { kind: "data", rows } : { kind: "empty" };
}
export function ExpensesPage(): ReactElement {
  const list = trpc.finance.expenses.useQuery();
  return (
    <DataTablePage title="Despesas" controls={<NewExpenseDialog />}>
      <DataTable
        columns={expenseColumns}
        label="Despesas"
        state={tableState(list.data, list.isError)}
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
  const expenseId = useSearchParams().get("despesa");
  const list = trpc.finance.payables.useQuery(expenseId === null ? {} : { expenseId });
  const purchase = expenseId ? list.data?.[0] : undefined;
  return (
    <DataTablePage
      title="Parcelas a pagar"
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
        columns={expenseId ? purchaseColumns : payableColumns}
        label="Parcelas a pagar"
        state={tableState(list.data, list.isError)}
        errorTitle="Falha ao carregar parcelas"
        empty={{
          title: "Nenhuma parcela encontrada",
          description: "Os vencimentos das despesas aparecem aqui.",
        }}
        onRetry={() => void list.refetch()}
      />
    </DataTablePage>
  );
}
