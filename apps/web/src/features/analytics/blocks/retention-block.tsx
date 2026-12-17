"use client";

import { trpc } from "~/lib/trpc";

import { RetentionBody } from "../cards/retention-card";
import { hasComparison, retentionState, useForecast } from "../cards/retention-state";
import { Block, type Placed } from "./block";
import { RETENTION } from "./metas";
import { unsettled } from "./money-blocks";
import { readOf } from "./use-money";

/**
 * Who continues from the current semester into the next, until there is a comparison to make. With
 * a comparison made the section stays as it was, so nothing is drawn while that is not known.
 */
export function useRetentionBlock(): Placed {
  const periods = trpc.dashboard.pedagogicalPeriods.useQuery();
  const semester = periods.data?.periods[0];
  const compares = Boolean(semester?.previous);
  const retention = trpc.dashboard.pedagogicalRetention.useQuery(
    { group: "school", periodId: semester?.id },
    { enabled: compares },
  );
  const row = retention.data?.rows.find((candidate) => candidate.id === semester?.id);
  const known = semester !== undefined && (!compares || retention.data !== undefined);
  const forecast = useForecast(known && !hasComparison(row, semester));
  if (!known) return null;
  const state = retentionState({ row, semester, forecast: forecast.data });
  if (state.kind === "realized" || state.kind === "empty") return null;
  if (state.kind === "loading") return unsettled(RETENTION, readOf(forecast));
  return {
    id: RETENTION.id,
    card: (
      <Block meta={RETENTION}>
        <RetentionBody semester={semester} state={state} />
      </Block>
    ),
  };
}
