"use client";
import { useSyncExternalStore } from "react";

const COMPACT = "(max-width: 639px)";

function subscribe(update: () => void): () => void {
  const media = globalThis.matchMedia?.(COMPACT);
  media?.addEventListener("change", update);
  return () => media?.removeEventListener("change", update);
}

/** On a phone a list keeps only the columns that fit without scrolling sideways. */
export function useCompactColumns(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => globalThis.matchMedia?.(COMPACT).matches ?? false,
    () => false,
  );
}
