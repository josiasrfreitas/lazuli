"use client";

import { keepPreviousData } from "@tanstack/react-query";

import { trpc } from "~/lib/trpc";

import type { CatalogResult, Results } from "../catalog-blocks/spec";
import { presentRows } from "./present";
import { readInput, type AnalyticsPeriod } from "./period";
import type { AnalyticsView, ViewRead } from "./views";

/*
 * Runs a view's reads through `catalog.run` (client `app`, the person's own session). While a new
 * period loads, the previous results stay on screen so numbers and charts glide to the new values
 * instead of flashing a skeleton.
 */

export type ViewResults =
  | { state: "loading" }
  | { state: "failed"; retry: () => void }
  | { state: "ready"; results: Results; fetching: boolean; stale: boolean; retry: () => void };

function presented(read: ViewRead, result: CatalogResult): CatalogResult {
  return result.status === "ok" ? { ...result, rows: presentRows(read, result.rows) } : result;
}

export function useViewResults({
  view,
  period,
  today,
}: {
  view: AnalyticsView;
  period: AnalyticsPeriod;
  today: string;
}): ViewResults {
  const reads = Object.entries(view.reads);
  const queries = trpc.useQueries((client) =>
    reads.map(([, read]) =>
      client.catalog.run(
        { key: read.key, input: readInput(read, { period, today }) },
        { placeholderData: keepPreviousData },
      ),
    ),
  );
  const retry = (): void => {
    for (const query of queries) void query.refetch();
  };
  if (queries.some((query) => query.isError && query.data === undefined))
    return { state: "failed", retry };
  if (queries.some((query) => query.data === undefined)) return { state: "loading" };
  const results: Record<string, CatalogResult> = {};
  for (const [index, [id, read]] of reads.entries())
    results[id] = presented(read, queries[index]!.data!);
  return {
    state: "ready",
    results,
    stale: queries.some((query) => query.isPlaceholderData || query.isError),
    fetching: queries.some((query) => query.isFetching),
    retry,
  };
}
