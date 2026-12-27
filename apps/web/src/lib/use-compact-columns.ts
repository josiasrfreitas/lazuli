"use client";
import { useCallback, useSyncExternalStore } from "react";

/** Whether the screen is at most this wide, so a list keeps only the columns that fit in it. */
export function useAtMost(pixels: number): boolean {
  const query = `(max-width: ${pixels}px)`;
  const subscribe = useCallback(
    (update: () => void) => {
      const media = globalThis.matchMedia?.(query);
      media?.addEventListener?.("change", update);
      return () => media?.removeEventListener?.("change", update);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => globalThis.matchMedia?.(query).matches ?? false,
    () => false,
  );
}

const PHONE = 639;
export const useCompactColumns = (): boolean => useAtMost(PHONE);
