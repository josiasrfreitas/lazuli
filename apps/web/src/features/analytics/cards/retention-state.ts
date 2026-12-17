"use client";

import type { RouterOutputs } from "@lazuli/api";

import { trpc, type QueryResult } from "~/lib/trpc";

import type { Period, Retention } from "../../pedagogical-analytics/model";

export type ForecastRead = RouterOutputs["dashboard"]["continuityForecast"];
type Next = NonNullable<ForecastRead["next"]>;
type Counts = NonNullable<ForecastRead["counts"]>;

/** The turn into a semester already started. */
export type Comparison =
  | { kind: "realized"; row: Retention }
  /** The semester started and nobody is enrolled in it yet: a gap in the records, not 0%. */
  | { kind: "unpublished" };

/** What can be said about who continues, from a comparison made down to what is still missing. */
export type RetentionState =
  | { kind: "loading" }
  | Comparison
  | { kind: "empty"; previous: string }
  /** The plan for the next semester, with the comparison already made kept beside it. */
  | { kind: "forecast"; from: string; next: Next; counts: Counts; past: Comparison | null }
  | { kind: "starts"; next: Next }
  | { kind: "unregistered" }
  /** The first semester registered, chosen when later ones have already started. */
  | { kind: "first"; period: string };

function hasComparison(row: Retention | undefined, semester: Period): row is Retention {
  if (!semester.previous || !row) return false;
  return row.base > 0 || row.entrants > 0 || row.due > 0;
}

/** `forecast` is undefined while it loads, and null where there is none to read. */
export function retentionState({
  row,
  semester,
  forecast,
}: {
  row: Retention | undefined;
  semester: Period;
  forecast: ForecastRead | null | undefined;
}): RetentionState {
  if (forecast === undefined) return { kind: "loading" };
  const past = hasComparison(row, semester) ? compared(row) : null;
  return planned({ semester, forecast, past }) ?? past ?? missing(semester, forecast);
}

function compared(row: Retention): Comparison {
  return row.base > 0 && row.both + row.entrants === 0
    ? { kind: "unpublished" }
    : { kind: "realized", row };
}

const isCurrent = (semester: Period, forecast: ForecastRead | null): boolean =>
  forecast?.current?.id === semester.id;

/** The school plans the next semester during the current one, so a plan comes before the past. */
function planned({
  semester,
  forecast,
  past,
}: {
  semester: Period;
  forecast: ForecastRead | null;
  past: Comparison | null;
}): RetentionState | null {
  if (!forecast?.next || !forecast.counts || !isCurrent(semester, forecast)) return null;
  const { next, counts } = forecast;
  return { kind: "forecast", from: semester.period, next, counts, past };
}

/** With nothing to forecast or compare: what is still missing. */
function missing(semester: Period, forecast: ForecastRead | null): RetentionState {
  if (semester.previous) return { kind: "empty", previous: semester.previous };
  if (!isCurrent(semester, forecast)) return { kind: "first", period: semester.period };
  return forecast?.next ? { kind: "starts", next: forecast.next } : { kind: "unregistered" };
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
