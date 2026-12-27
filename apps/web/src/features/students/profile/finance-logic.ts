import { useState } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import type { RouterOutputs } from "@lazuli/api";
import {
  FINANCE_INSTALLMENTS_PAGE_SIZE,
  orderKindSchema,
  type FinanceInstallmentRow,
} from "@lazuli/validators";
import { trpc, type QueryResult } from "~/lib/trpc";
import { INSTALLMENT_STATUSES } from "~/features/installments/filters";
import type { InstallmentSituation } from "~/features/installments/column-policy";

export type FinanceData = Extract<RouterOutputs["finance"]["installments"], { view: "all" }>;
/** Everything that is not a book. */
const LISTED_ORIGINS = orderKindSchema.options.filter((origin) => origin !== "MATERIAL");
type Result = RouterOutputs["finance"]["installments"];
export type StudentFinanceState = {
  query: QueryResult<Result>;
  summary: QueryResult<RouterOutputs["finance"]["studentSummary"]>;
  /** Books and all their installments; they never enter the paginated list. */
  books: QueryResult<RouterOutputs["finance"]["studentBooks"]>;
  /** The contract the hub shows; undefined shows every contract. */
  contractId: string | undefined;
  data: FinanceData | undefined;
  page: number;
  setPage: (page: number) => void;
  situations: InstallmentSituation[];
  setSituations: (values: string[]) => void;
  payment: FinanceInstallmentRow | null;
  setPayment: (row: FinanceInstallmentRow | null) => void;
  registered: () => void;
};

export function useStudentFinance(
  id: string,
  {
    summary: providedSummary,
    contractId,
  }: { summary?: StudentFinanceState["summary"] | undefined; contractId?: string | undefined } = {},
): StudentFinanceState {
  // Another contract starts on its first page.
  const [paging, setPaging] = useState({ contractId, page: 1 });
  const page = paging.contractId === contractId ? paging.page : 1;
  const setPage = (next: number): void => setPaging({ contractId, page: next });
  const [situations, setSelectedSituations] = useState<InstallmentSituation[]>([]);
  const [payment, setPayment] = useState<FinanceInstallmentRow | null>(null);
  const utils = trpc.useUtils();
  const ownSummary = trpc.finance.studentSummary.useQuery(
    { studentId: id },
    {
      enabled: providedSummary === undefined,
      staleTime: 0,
    },
  );
  const summary = providedSummary ?? ownSummary;
  const books = trpc.finance.studentBooks.useQuery({ studentId: id }, { staleTime: 0 });
  const query = trpc.finance.installments.useQuery(
    {
      studentId: id,
      ...(contractId ? { contractId } : {}),
      view: "all",
      page,
      pageSize: FINANCE_INSTALLMENTS_PAGE_SIZE,
      origins: LISTED_ORIGINS,
      ...(situations.length > 0 ? { statuses: situations } : {}),
    },
    // The current rows stay in place while another page or filter arrives.
    { staleTime: 0, placeholderData: keepPreviousData },
  );
  return {
    query,
    summary,
    books,
    contractId,
    data: query.data?.view === "all" ? query.data : undefined,
    page,
    setPage,
    situations,
    payment,
    setPayment,
    setSituations: (values): void => {
      setSelectedSituations(INSTALLMENT_STATUSES.filter((status) => values.includes(status)));
      setPage(1);
    },
    registered: (): void => {
      setPayment(null);
      setPage(1);
      void utils.finance.installments.invalidate();
      void utils.finance.studentBooks.invalidate();
      void utils.students.list.invalidate();
    },
  };
}

type Books = RouterOutputs["finance"]["studentBooks"];

/** The books of the contract the hub shows and the ones sold without a contract, or all of them. */
export function scopedBooks({ books, contractId }: StudentFinanceState): Books | undefined {
  if (!books.data || !contractId) return books.data;
  return {
    ...books.data,
    groups: books.data.groups.filter(
      (group) => group.contractId === null || group.contractId === contractId,
    ),
    planned: books.data.planned.filter((book) => book.contractId === contractId),
  };
}
