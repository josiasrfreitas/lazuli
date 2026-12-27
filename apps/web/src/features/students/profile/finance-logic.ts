import { useState } from "react";
import type { RouterOutputs } from "@lazuli/api";
import {
  FINANCE_INSTALLMENTS_PAGE_SIZE,
  orderKindSchema,
  type FinanceInstallmentRow,
} from "@lazuli/validators";
import { trpc, type QueryResult } from "~/lib/trpc";
import { INSTALLMENT_STATUSES } from "~/features/installments/filters";
import { useAnnouncePayment } from "~/features/installments/announce-payment";
import type { RegisteredPayment } from "~/features/installments/payment/registered-payment";
import type { InstallmentSituation } from "~/features/installments/column-policy";

export type FinanceData = Extract<RouterOutputs["finance"]["installments"], { view: "all" }>;
export type ChargeOrigin = (typeof orderKindSchema.options)[number];
type Result = RouterOutputs["finance"]["installments"];
export type StudentFinanceState = {
  query: QueryResult<Result>;
  summary: QueryResult<RouterOutputs["finance"]["studentSummary"]>;
  /** Books and all their installments; the ones without a charge appear only here. */
  books: QueryResult<RouterOutputs["finance"]["studentBooks"]>;
  /** The contract the hub shows; undefined shows every contract. */
  contractId: string | undefined;
  data: FinanceData | undefined;
  page: number;
  setPage: (page: number) => void;
  situations: InstallmentSituation[];
  setSituations: (values: string[]) => void;
  origins: ChargeOrigin[];
  setOrigins: (values: string[]) => void;
  payment: FinanceInstallmentRow | null;
  setPayment: (row: FinanceInstallmentRow | null) => void;
  registered: (payment: RegisteredPayment) => void;
};

function useScopedInstallments({
  id,
  contractId,
  page,
  origins,
  situations,
}: Pick<StudentFinanceState, "contractId" | "page" | "origins" | "situations"> & {
  id: string;
}): StudentFinanceState["query"] {
  return trpc.finance.installments.useQuery(
    {
      studentId: id,
      ...(contractId ? { contractId } : {}),
      view: "all",
      page,
      pageSize: FINANCE_INSTALLMENTS_PAGE_SIZE,
      ...(origins.length > 0 ? { origins } : {}),
      ...(situations.length > 0 ? { statuses: situations } : {}),
    },
    {
      staleTime: 0,
      // The current rows stay while another page or filter of the same scope arrives.
      placeholderData: (previous, previousQuery) => {
        const key = previousQuery?.queryKey as
          | readonly [readonly string[], { input?: { studentId?: string; contractId?: string } }]
          | undefined;
        const before = key?.[1].input;
        return before?.studentId === id && before.contractId === contractId ? previous : undefined;
      },
    },
  );
}

export function useStudentFinance(
  id: string,
  {
    summary: providedSummary,
    contractId,
    scopeReady = true,
  }: {
    summary?: StudentFinanceState["summary"] | undefined;
    contractId?: string | undefined;
    /** False until the periods say which contract is shown. */
    scopeReady?: boolean;
  } = {},
): StudentFinanceState {
  // Another contract starts on its first page.
  const [paging, setPaging] = useState({ contractId, page: 1 });
  const page = paging.contractId === contractId ? paging.page : 1;
  const setPage = (next: number): void => setPaging({ contractId, page: next });
  const [situations, setSelectedSituations] = useState<InstallmentSituation[]>([]);
  const [origins, setSelectedOrigins] = useState<ChargeOrigin[]>([]);
  const [payment, setPayment] = useState<FinanceInstallmentRow | null>(null);
  const utils = trpc.useUtils();
  const announcePayment = useAnnouncePayment();
  const ownSummary = trpc.finance.studentSummary.useQuery(
    { studentId: id },
    {
      enabled: providedSummary === undefined,
      staleTime: 0,
    },
  );
  const summary = providedSummary ?? ownSummary;
  const books = trpc.finance.studentBooks.useQuery({ studentId: id }, { staleTime: 0 });
  const query = useScopedInstallments({ id, contractId, page, origins, situations });
  return {
    query,
    summary,
    books,
    contractId,
    // Until then the read spans every contract: not the figures of the one about to be shown.
    data: scopeReady && query.data?.view === "all" ? query.data : undefined,
    page,
    setPage,
    situations,
    origins,
    setOrigins: (values): void => {
      setSelectedOrigins(orderKindSchema.options.filter((origin) => values.includes(origin)));
      setPage(1);
    },
    payment,
    setPayment,
    setSituations: (values): void => {
      setSelectedSituations(INSTALLMENT_STATUSES.filter((status) => values.includes(status)));
      setPage(1);
    },
    registered: (payment): void => {
      setPayment(null);
      setPage(1);
      void utils.finance.installments.invalidate();
      void utils.finance.studentBooks.invalidate();
      void utils.students.list.invalidate();
      void announcePayment(payment);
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
