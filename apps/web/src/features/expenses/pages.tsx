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
const sharedColumns: DataTableColumn<Expense | Payable>[] = [
  { id: "supplier", header: "Fornecedor", cell: (row) => row.supplier },
  { id: "reason", header: "Motivo", cell: (row) => row.reason },
  {
    id: "amount",
    header: "Valor",
    numeric: true,
    cell: (row) => formatBRLFromCents(row.amountCents),
  },
];
const expenseColumns: DataTableColumn<Expense>[] = [
  ...sharedColumns,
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
const payableColumns: DataTableColumn<Payable>[] = [
  { id: "due", header: "Vencimento", cell: (row) => formatDateOnlyBR(row.dueDate) },
  ...sharedColumns,
  {
    id: "open",
    header: "Saldo em aberto",
    numeric: true,
    cell: (row) => formatBRLFromCents(row.openCents),
  },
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
  return (
    <DataTablePage title="Parcelas a pagar">
      <DataTable
        columns={payableColumns}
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
