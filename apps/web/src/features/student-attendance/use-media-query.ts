"use client";
import { useSyncExternalStore } from "react";

/** Subscribes to a CSS media query. The server snapshot assumes the phone layout. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = globalThis.matchMedia(query);
      list.addEventListener("change", notify);
      return () => list.removeEventListener("change", notify);
    },
    () => globalThis.matchMedia(query).matches,
    () => false,
  );
}

/** True while the document is visible; polling pauses when the tab is hidden. */
export function useDocumentVisible(): boolean {
  return useSyncExternalStore(
    (notify) => {
      document.addEventListener("visibilitychange", notify);
      return () => document.removeEventListener("visibilitychange", notify);
    },
    () => document.visibilityState === "visible",
    () => true,
  );
}
