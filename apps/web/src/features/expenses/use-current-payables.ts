"use client";
import { trpc } from "~/lib/trpc";
import type { Payable } from "./use-supplier-payment-registration";

export type CurrentPayables = {
  rows: Payable[];
  /** The open balance of every row, as the server has it now. */
  balance: "ready" | "loading" | "failed";
  retryBalance: () => void;
};

/** The selection keeps the balance it was made with; an outdated one is read again. */
export function useCurrentPayables(rows: Payable[], outdated: boolean): CurrentPayables {
  const readings = trpc.useQueries((client) =>
    (outdated ? rows : []).map(({ expenseId, dueDate }) =>
      client.finance.payables(
        { expenseId, dueFrom: dueDate, dueTo: dueDate },
        // Never an earlier reading: it may come from before the payment without an answer.
        { staleTime: 0, gcTime: 0 },
      ),
    ),
  );
  const retryBalance = (): void => {
    for (const reading of readings) void reading.refetch();
  };
  if (!outdated) return { rows, balance: "ready", retryBalance };
  if (readings.some(({ isFetching }) => isFetching))
    return { rows, balance: "loading", retryBalance };
  if (readings.some(({ isError }) => isError)) return { rows, balance: "failed", retryBalance };
  if (!readings.every(({ isSuccess }) => isSuccess))
    return { rows, balance: "loading", retryBalance };
  const current = new Map(
    readings.flatMap(({ data }) => data?.rows ?? []).map((row) => [row.id, row]),
  );
  return {
    // An installment that is no longer there has nothing left to pay.
    rows: rows.map((row) => current.get(row.id) ?? { ...row, openCents: 0 }),
    balance: "ready",
    retryBalance,
  };
}
