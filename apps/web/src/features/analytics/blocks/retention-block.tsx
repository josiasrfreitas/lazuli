"use client";

import { trpc } from "~/lib/trpc";

import { RetentionBody } from "../cards/retention-card";
import { retentionState, useForecast, type RetentionState } from "../cards/retention-state";
import type { Period, Retention } from "../../pedagogical-analytics/model";
import { Block, type Placed } from "./block";
import { RETENTION } from "./metas";
import { unsettled } from "./money-blocks";
import { readOf } from "./use-money";

/**
 * Who continues from the current semester into the next, with the turn already made below it. Where
 * there is only that turn the section stays as it was, so nothing is drawn while it is not known.
 */
export function useRetentionBlock(): Placed {
  const { semester, row, known } = useCurrentTurn();
  const forecast = useForecast(known);
  if (!known || !semester) return null;
  const state = retentionState({ row, semester, forecast: forecast.data });
  if (state.kind === "loading") return unsettled(RETENTION, readOf(forecast));
  return drawn(semester, state);
}

/** The latest semester started and its comparison, once it is known whether there is one. */
function useCurrentTurn(): { semester: Period | undefined; row?: Retention; known: boolean } {
  const periods = trpc.dashboard.pedagogicalPeriods.useQuery();
  const semester = periods.data?.periods[0];
  const compares = Boolean(semester?.previous);
  const { data } = trpc.dashboard.pedagogicalRetention.useQuery(
    { group: "school", periodId: semester?.id },
    { enabled: compares },
  );
  const row = data?.rows.find((candidate) => candidate.id === semester?.id);
  return { semester, ...(row && { row }), known: semester !== undefined && (!compares || !!data) };
}

function drawn(semester: Period, state: RetentionState): Placed {
  if (state.kind === "realized" || state.kind === "empty") return null;
  return {
    id: RETENTION.id,
    card: (
      <Block meta={RETENTION}>
        <RetentionBody semester={semester} state={state} />
      </Block>
    ),
  };
}
