"use client";

import type { RouterOutputs } from "@lazuli/api";
import { keepPreviousData } from "@tanstack/react-query";

import { trpc } from "~/lib/trpc";

import type { PeriodMonths } from "./money-model";

export type MoneySeries = RouterOutputs["finance"]["moneySeries"];

/* How a block reads: the data once there is any, whether it still belongs to the
 * period before (the drawing dims until the new one arrives), and a retry. A refresh of the same
 * period is quiet. */

export type Read<Data> = {
  data: Data | undefined;
  failed: boolean;
  busy: boolean;
  retry: () => void;
};

type Query<Data> = {
  data: Data | undefined;
  isError: boolean;
  isFetching: boolean;
  isPlaceholderData: boolean;
  refetch: () => Promise<object>;
};

export function readOf<Data>(query: Query<Data>): Read<Data> {
  return {
    data: query.data,
    // While it is tried again the block goes back to its shape, not to the error it had.
    failed: query.isError && !query.isFetching,
    busy: query.isPlaceholderData,
    retry: () => void query.refetch(),
  };
}

/** The school's money by month over the period, the month in progress apart. */
export function useMoneySeries(months: PeriodMonths, enabled = true): Read<MoneySeries> {
  return readOf(
    trpc.finance.moneySeries.useQuery({ months }, { enabled, placeholderData: keepPreviousData }),
  );
}
