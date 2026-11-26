"use client";

import {
  parseAsInteger,
  parseAsString,
  parseAsStringLiteral,
  useQueryStates,
  type inferParserType,
} from "nuqs";
import {
  civilDateSchema,
  expenseSortSchema,
  financeInstallmentsPaginationPolicy as pagination,
  payableSortSchema,
  payableStatusSchema,
} from "@lazuli/validators";

const parsers = {
  fornecedor: parseAsString,
  motivo: parseAsString,
  ordem: parseAsString,
  situacao: parseAsStringLiteral(payableStatusSchema.options),
  de: parseAsString,
  ate: parseAsString,
  pagina: parseAsInteger,
  tamanho: parseAsInteger,
};
type Patch = Partial<inferParserType<typeof parsers>>;

export function useExpenseFilters() {
  const [params, setParams] = useQueryStates(parsers, { history: "push" });
  const dueFrom = civilDateSchema.safeParse(params.de).data;
  const end = civilDateSchema.safeParse(params.ate).data;
  const dueTo = end && (!dueFrom || dueFrom <= end) ? end : undefined;
  const common = {
    page: Math.max(1, params.pagina ?? 1),
    pageSize:
      pagination.pageSizeSchema.safeParse(params.tamanho).data ?? pagination.defaultPageSize,
    supplier: params.fornecedor || undefined,
    reason: params.motivo || undefined,
  };
  return {
    common,
    dueFrom,
    dueTo,
    status: params.situacao ?? "abertas",
    expenseSort: expenseSortSchema.safeParse(params.ordem).data ?? "recentes",
    payableSort: payableSortSchema.safeParse(params.ordem).data ?? "vencimento",
    setFilters: (patch: Patch) => void setParams({ ...patch, pagina: null }),
    setPage: (pagina: number) => void setParams({ pagina: pagina > 1 ? pagina : null }),
  };
}
export type ExpenseFilters = ReturnType<typeof useExpenseFilters>;
