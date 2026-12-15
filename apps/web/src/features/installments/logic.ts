"use client";

import { useCallback, useEffect } from "react";
import { parseAsString, useQueryStates } from "nuqs";
import {
  financeInstallmentsPaginationPolicy,
  type FinanceInstallmentsOutput,
} from "@lazuli/validators";
import { trpc, type QueryResult } from "~/lib/trpc";
import { pageWithinRange, useUrlPagination } from "~/lib/pagination";
import {
  hasInstallmentFilters,
  normalizeFilters,
  queryInput,
  searchPatch,
  type InstallmentFilterPatch,
} from "./filters";

export type InitialInstallmentsData = { data: FinanceInstallmentsOutput; updatedAt: number };

const parsers = {
  aluno: parseAsString,
  pagador: parseAsString,
  status: parseAsString,
  busca: parseAsString,
  situacoes: parseAsString,
  origens: parseAsString,
  vencimentoDe: parseAsString,
  vencimentoAte: parseAsString,
  valorDe: parseAsString,
  valorAte: parseAsString,
};
type InstallmentUrlParams = Record<keyof typeof parsers, string | null>;

function filtersFromUrl(
  params: InstallmentUrlParams,
  pagination: Pick<ReturnType<typeof normalizeFilters>, "page" | "pageSize">,
): ReturnType<typeof normalizeFilters> {
  return normalizeFilters(
    {
      studentId: params.aluno,
      payerId: params.pagador,
      status: params.status,
      search: params.busca,
      situations: params.situacoes,
      origins: params.origens,
      dueFrom: params.vencimentoDe,
      dueTo: params.vencimentoAte,
      amountFrom: params.valorDe,
      amountTo: params.valorAte,
    },
    pagination,
  );
}
type InstallmentsState = {
  filters: ReturnType<typeof normalizeFilters>;
  data: FinanceInstallmentsOutput | undefined;
  query: QueryResult<FinanceInstallmentsOutput>;
  setPage: (page: number) => void;
  setPageSize: (pageSize: number) => void;
  setSearch: (value: string) => void;
  setFilters: (patch: InstallmentFilterPatch) => void;
};

type InstallmentsQueryScope = Pick<
  ReturnType<typeof queryInput>,
  | "search"
  | "studentId"
  | "payerId"
  | "view"
  | "statuses"
  | "origins"
  | "dueFrom"
  | "dueTo"
  | "amountFromCents"
  | "amountToCents"
>;

export function urlParamsForFilterPatch(patch: InstallmentFilterPatch): Partial<{
  aluno: string | null;
  pagador: string | null;
  status: string | null;
  situacoes: string | null;
  origens: string | null;
  vencimentoDe: string | null;
  vencimentoAte: string | null;
  valorDe: string | null;
  valorAte: string | null;
}> {
  const params: ReturnType<typeof urlParamsForFilterPatch> = {};
  if (patch.studentId !== undefined) params.aluno = patch.studentId;
  if (patch.payerId !== undefined) params.pagador = patch.payerId;
  if (patch.status !== undefined) params.status = patch.status;
  if (patch.situations !== undefined) params.situacoes = patch.situations;
  if (patch.origins !== undefined) params.origens = patch.origins;
  if (patch.dueFrom !== undefined) params.vencimentoDe = patch.dueFrom;
  if (patch.dueTo !== undefined) params.vencimentoAte = patch.dueTo;
  if (patch.amountFrom !== undefined) params.valorDe = patch.amountFrom;
  if (patch.amountTo !== undefined) params.valorAte = patch.amountTo;
  return params;
}

export function sameInstallmentsQueryScope(
  previous: InstallmentsQueryScope | undefined,
  current: InstallmentsQueryScope,
): boolean {
  return (
    previous !== undefined &&
    previous.studentId === current.studentId &&
    previous.payerId === current.payerId &&
    previous.search === current.search &&
    previous.view === current.view &&
    sameInstallmentsQueryFilters(previous, current)
  );
}

function sameInstallmentsQueryFilters(
  previous: InstallmentsQueryScope,
  current: InstallmentsQueryScope,
): boolean {
  return (
    JSON.stringify(previous.statuses ?? []) === JSON.stringify(current.statuses ?? []) &&
    JSON.stringify(previous.origins ?? []) === JSON.stringify(current.origins ?? []) &&
    previous.dueFrom === current.dueFrom &&
    previous.dueTo === current.dueTo &&
    previous.amountFromCents === current.amountFromCents &&
    previous.amountToCents === current.amountToCents
  );
}

export function effectivePageCorrection({
  page,
  pageCount,
  placeholder,
  fetching,
}: {
  page: number;
  pageCount: number;
  placeholder: boolean;
  fetching: boolean;
}): number | null {
  if (placeholder || fetching) return null;
  const corrected = pageWithinRange(page, pageCount);
  return corrected === page ? null : corrected;
}

export function useInstallments(initial?: InitialInstallmentsData): InstallmentsState {
  const [params, setParams] = useQueryStates(parsers);
  const pagination = useUrlPagination(financeInstallmentsPaginationPolicy);
  const filters = filtersFromUrl(params, pagination);
  const input = queryInput(filters);
  const defaultList =
    filters.page === 1 &&
    filters.pageSize === financeInstallmentsPaginationPolicy.defaultPageSize &&
    !hasInstallmentFilters(filters);
  const query = useList(input, defaultList ? initial : undefined);
  const data = query.data?.view === input.view ? query.data : undefined;
  const setPage = pagination.setPage;
  useEffect(() => {
    if (params.status !== "pagas") return;
    void setParams({ status: null, situacoes: params.situacoes ?? "PAID" });
  }, [params.status, params.situacoes, setParams]);
  useEffect(() => {
    if (data === undefined) return;
    const page = effectivePageCorrection({
      page: filters.page,
      pageCount: data.pageCount,
      placeholder: query.isPlaceholderData,
      fetching: query.isFetching,
    });
    if (page !== null) setPage(page);
  }, [data, query.isPlaceholderData, query.isFetching, filters.page, setPage]);
  const setSearch = useCallback(
    (value: string) => {
      void setParams({ busca: searchPatch(value).search });
      setPage(1);
    },
    [setPage, setParams],
  );
  return {
    filters,
    data,
    query,
    setPage,
    setPageSize: pagination.setPageSize,
    setSearch,
    setFilters: (patch) => {
      void setParams(urlParamsForFilterPatch(patch));
      setPage(1);
    },
  };
}

function useList(
  input: ReturnType<typeof queryInput>,
  initial?: InitialInstallmentsData,
): QueryResult<FinanceInstallmentsOutput> {
  return trpc.finance.installments.useQuery(input, {
    ...(initial ? { initialData: initial.data, initialDataUpdatedAt: initial.updatedAt } : {}),
    placeholderData: (previous, previousQuery) => {
      const key = (
        previousQuery?.queryKey as
          | readonly [readonly string[], { input?: InstallmentsQueryScope }]
          | undefined
      )?.[1];
      return sameInstallmentsQueryScope(key?.input, input) ? previous : undefined;
    },
  });
}
