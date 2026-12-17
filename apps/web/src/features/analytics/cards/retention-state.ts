"use client";

import type { RouterOutputs } from "@lazuli/api";

import { trpc, type QueryResult } from "~/lib/trpc";

import type { Period, Retention } from "../../pedagogical-analytics/model";

export type ForecastRead = RouterOutputs["dashboard"]["continuityForecast"];
type Next = NonNullable<ForecastRead["next"]>;
type Counts = NonNullable<ForecastRead["counts"]>;

/** What can be said about who continues, from a comparison made down to what is still missing. */
export type RetentionState =
  | { kind: "loading" }
  | { kind: "realized"; row: Retention }
  /** The semester started and nobody is enrolled in it yet: a gap in the records, not 0%. */
  | { kind: "unpublished" }
  | { kind: "empty"; previous: string }
  | { kind: "forecast"; from: string; next: Next; counts: Counts }
  | { kind: "starts"; next: Next }
  | { kind: "unregistered" }
  /** The first semester registered, chosen when later ones have already started. */
  | { kind: "first"; period: string };

export function hasComparison(row: Retention | undefined, semester: Period): row is Retention {
  if (!semester.previous || !row) return false;
  return row.base > 0 || row.entrants > 0 || row.due > 0;
}

export function retentionState({
  row,
  semester,
  forecast,
}: {
  row: Retention | undefined;
  semester: Period;
  forecast: ForecastRead | undefined;
}): RetentionState {
  if (hasComparison(row, semester)) return compared(row);
  return forecast ? awaited(semester, forecast) : { kind: "loading" };
}

function compared(row: Retention): RetentionState {
  return row.base > 0 && row.both + row.entrants === 0
    ? { kind: "unpublished" }
    : { kind: "realized", row };
}

/** Before there is a comparison: the forecast, or what is still missing to have one. */
function awaited(semester: Period, { current, next, counts }: ForecastRead): RetentionState {
  const ahead = current?.id === semester.id;
  if (ahead && next && counts) return { kind: "forecast", from: current.period, next, counts };
  if (semester.previous) return { kind: "empty", previous: semester.previous };
  if (!ahead) return { kind: "first", period: semester.period };
  return next ? { kind: "starts", next } : { kind: "unregistered" };
}

/**
 * These reads follow the plan while the team closes the classes. `useOrganizationRefresh`
 * invalidates them with the rest of the dashboard; nothing is kept after leaving the screen, so
 * coming back never shows an old number first, and returning to the window reads them again.
 */
export const LIVE_READ = { gcTime: 0, staleTime: 0, refetchOnWindowFocus: "always" } as const;

export function useForecast(enabled: boolean): QueryResult<ForecastRead> {
  return trpc.dashboard.continuityForecast.useQuery(undefined, { ...LIVE_READ, enabled });
}
