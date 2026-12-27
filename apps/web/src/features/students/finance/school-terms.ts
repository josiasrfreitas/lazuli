"use client";
import { useMemo } from "react";
import { trpc } from "~/lib/trpc";
import type { SchoolTerms } from "./sheet-state";

const FRESH_MS = 300_000;

/** What Settings offers a new contract; null when the school has not written it yet. */
export function useSchoolTerms(enabled: boolean): {
  terms: SchoolTerms | null;
  loading: boolean;
  /** Known to be missing, and not only on its way. */
  unset: boolean;
} {
  const { data, isPending } = trpc.finance.readContractOffer.useQuery(undefined, {
    enabled,
    // Whoever goes to Settings to write them finds them here when coming back.
    staleTime: ({ state }) => (state.data ? FRESH_MS : 0),
  });
  const terms = useMemo(
    () =>
      enabled && data
        ? {
            monthly: data.tuitionCeilingCents,
            lateFee: data.fixedLateFeeCents ?? null,
            interestPct: data.interestRatePctMonthly,
            punctualityPct: data.punctualityDiscountPct,
          }
        : null,
    [enabled, data],
  );
  return { terms, loading: enabled && isPending, unset: enabled && data === null };
}
/** Asked for when the pointer or the focus reaches "Nova matrícula". */
export function useWarmTerms(): () => void {
  const utils = trpc.useUtils();
  return () => void utils.finance.readContractOffer.prefetch(undefined, { staleTime: FRESH_MS });
}
