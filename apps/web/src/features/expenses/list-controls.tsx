"use client";

import { useState, type ReactElement } from "react";
import { ArrowDownUp } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  TableFilters,
  type TableFilterField,
  type RemoteOptionsResult,
} from "@lazuli/ui";
import { MAX_EXPENSE_REASON_LENGTH, payableStatusSchema } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import type { ExpenseFilters } from "./list-filters";
import { NewExpenseDialog } from "./new-expense-dialog";

function useNameField(field: "supplier" | "reason", filters: ExpenseFilters): TableFilterField {
  const [search, setSearch] = useState("");
  const query = search.trim();
  const lookup = trpc.finance.expenseFilterOptions.useQuery({ field, query });
  const selected = filters.common[field];
  const setName = (name: string | null): void =>
    filters.setFilters(field === "supplier" ? { fornecedor: name } : { motivo: name });
  let result: RemoteOptionsResult = { status: "loading", query };
  if (lookup.isError) result = { status: "error", query, onRetry: () => void lookup.refetch() };
  else if (lookup.data)
    result = {
      status: "ready",
      query,
      options: lookup.data.names.map((name) => ({ id: name, label: name })),
      hasMore: lookup.data.hasMore,
    };
  return {
    id: field,
    label: field === "supplier" ? "Fornecedor" : "Motivo",
    kind: "remote-options",
    promoted: true,
    selected: selected ? [selected] : [],
    selectedOptions: selected ? [{ id: selected, label: selected }] : [],
    search,
    searchMaxLength: MAX_EXPENSE_REASON_LENGTH,
    result,
    onSearchChange: setSearch,
    onChange: (ids) => setName(ids.at(-1) ?? null),
    onClear: () => setName(null),
  };
}

function payableFields(filters: ExpenseFilters): TableFilterField[] {
  return [
    {
      id: "due",
      label: "Vencimento",
      kind: "period",
      from: filters.dueFrom ?? "",
      to: filters.dueTo ?? "",
      onChange: (from, to) => {
        if (from && to && from > to) {
          if (from === filters.dueFrom) from = "";
          else to = "";
        }
        filters.setFilters({ de: from || null, ate: to || null });
      },
      onClear: () => filters.setFilters({ de: null, ate: null }),
    },
    {
      id: "status",
      label: "Situação",
      kind: "options",
      selectionMode: "single",
      options: [
        { id: "abertas", label: "Em aberto" },
        { id: "quitadas", label: "Quitadas" },
        { id: "todas", label: "Todas" },
      ],
      selected: filters.status === "todas" ? [] : [filters.status],
      onChange: (ids) =>
        filters.setFilters({ situacao: payableStatusSchema.safeParse(ids[0]).data ?? "todas" }),
      onClear: () => filters.setFilters({ situacao: "todas" }),
    },
  ];
}
const expenseOrders = [
  { value: "recentes", label: "Cadastro mais recente" },
  { value: "antigas", label: "Cadastro mais antigo" },
  { value: "fornecedor", label: "Fornecedor (A–Z)" },
  { value: "competencia", label: "Competência mais antiga" },
];
const payableOrders = [
  { value: "vencimento", label: "Vencimento mais antigo" },
  { value: "vencimento-desc", label: "Vencimento mais recente" },
];

export function ExpenseListControls({
  filters,
  compact,
  payables = false,
}: {
  filters: ExpenseFilters;
  compact: boolean;
  payables?: boolean;
}): ReactElement {
  const fields = [useNameField("supplier", filters), useNameField("reason", filters)];
  if (payables) fields.push(...payableFields(filters));
  const items = payables ? payableOrders : expenseOrders;
  const sort = payables ? filters.payableSort : filters.expenseSort;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <TableFilters
        fields={compact ? fields.map((field) => ({ ...field, promoted: false })) : fields}
        onClearAll={() =>
          filters.setFilters({
            fornecedor: null,
            motivo: null,
            de: null,
            ate: null,
            situacao: payables ? "todas" : null,
          })
        }
      />
      <div>
        <Select
          items={items}
          value={sort}
          onValueChange={(next) => filters.setFilters({ ordem: next })}
        >
          <SelectTrigger
            size="sm"
            aria-label={`Ordenar por: ${items.find((item) => item.value === sort)?.label}`}
          >
            <ArrowDownUp aria-hidden="true" className="size-4" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {!payables && <NewExpenseDialog />}
    </div>
  );
}
