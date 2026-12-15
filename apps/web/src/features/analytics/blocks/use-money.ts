"use client";

import { keepPreviousData } from "@tanstack/react-query";

import { trpc } from "~/lib/trpc";

import type { PeriodMonths } from "./money-model";

/* How a block reads: the data once there is any, whether it is being refreshed, and a retry. */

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
  refetch: () => Promise<object>;
};

export function readOf<Data>(query: Query<Data>): Read<Data> {
  return {
    data: query.data,
    failed: query.isError,
    busy: query.isFetching,
    retry: () => void query.refetch(),
  };
}

/** The school's money by month over the period, the month in progress apart. */
export function useMoneySeries(months: PeriodMonths, enabled = true): Read<MoneySeries> {
  return readOf(
    trpc.finance.moneySeries.useQuery({ months }, { enabled, placeholderData: keepPreviousData }),
  );
}

export type MoneySeries = NonNullable<ReturnType<typeof trpc.finance.moneySeries.useQuery>["data"]>;
