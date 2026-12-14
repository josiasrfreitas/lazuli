"use client";

import { trpc } from "~/lib/trpc";

import { demoPeriods } from "../../pedagogical-analytics/demo";
import type { Period } from "../../pedagogical-analytics/model";
import type { CardPeriod } from "../card-props";

const PERIODS_STALE_MS = 300_000;

export type SemesterState =
  | { state: "loading" }
  | { state: "failed"; retry: () => void }
  | { state: "none" }
  | { state: "ready"; semester: Period };

/**
 * The semester a pedagogical card reads: the one chosen in the module, or else the current one
 * (the first that `dashboard.pedagogicalPeriods` lists, as the module itself defaults).
 */
export function useCardSemester(period: CardPeriod): SemesterState {
  const query = trpc.dashboard.pedagogicalPeriods.useQuery(undefined, {
    enabled: !period.demo && period.semester === null,
    staleTime: PERIODS_STALE_MS,
  });
  if (period.semester) return { state: "ready", semester: period.semester };
  if (period.demo) return { state: "ready", semester: demoPeriods[0]! };
  if (query.isError) return { state: "failed", retry: () => void query.refetch() };
  if (!query.data) return { state: "loading" };
  const current = query.data.periods[0];
  return current ? { state: "ready", semester: current } : { state: "none" };
}
