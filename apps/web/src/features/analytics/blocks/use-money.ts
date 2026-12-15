"use client";

import type { RouterOutputs } from "@lazuli/api";
import { keepPreviousData } from "@tanstack/react-query";
import { useState } from "react";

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

/**
 * A second read of a block. It is settled once it answered or failed, and stays so while it is
 * tried again; a failure is known as one, and never taken for "nothing there".
 */
export type Part = { settled: boolean; failed: boolean; retrying: boolean; retry: () => void };

export function partOf<Data>(query: Query<Data> & { isFetched: boolean }): Part {
  const known = query.data !== undefined;
  return {
    settled: known || query.isFetched,
    failed: !known && query.isFetched,
    retrying: query.isFetching,
    retry: () => void query.refetch(),
  };
}

/**
 * What a block of several reads shows: all of one period. Until every read of the new period
 * settled it stays on the last whole one, dimmed, whatever the order the answers come in.
 */
export function useWhole<Whole extends object>(
  current: Whole | null,
  same: (left: Whole, right: Whole) => boolean,
): { shown: Whole | null; busy: boolean } {
  const [last, setLast] = useState<Whole | null>(null);
  if (current && (!last || !same(last, current))) setLast(current);
  return { shown: current ?? last, busy: !current && last !== null };
}

/** The school's money by month over the period, the month in progress apart. */
export function useMoneySeries(months: PeriodMonths, enabled = true): Read<MoneySeries> {
  return readOf(
    trpc.finance.moneySeries.useQuery({ months }, { enabled, placeholderData: keepPreviousData }),
  );
}
