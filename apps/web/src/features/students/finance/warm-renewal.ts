"use client";
import { trpc } from "~/lib/trpc";
import { preloadSheet } from "./sheet-frame";
import { useStore } from "./store";

export const GOING_FRESH_MS = 60_000;

/** Asked for when the pointer or the focus reaches "Nova matrícula", so the sheet opens already filled. */
export function useWarmRenewal(): () => void {
  const { ledger } = useStore();
  const utils = trpc.useUtils();
  return () => {
    preloadSheet();
    if (ledger)
      void utils.continuity.read.prefetch(
        { studentId: ledger.studentId },
        { staleTime: GOING_FRESH_MS },
      );
  };
}
