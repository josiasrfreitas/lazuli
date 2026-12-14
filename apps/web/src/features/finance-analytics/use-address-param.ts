"use client";

import { useSearchParams } from "next/navigation";

/**
 * One parameter of the address, read through Next's search params (which follow
 * `history.pushState`) and written in place: `push` adds a history entry (a subject, as the
 * pedagogical page does), `replace` does not (a year or period). An empty value removes it.
 */
export function useAddressParam(
  key: string,
): [string | null, (value: string, mode: "push" | "replace") => void] {
  const search = useSearchParams();
  function set(value: string, mode: "push" | "replace"): void {
    const url = new URL(globalThis.location.href);
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
    if (mode === "replace") globalThis.history.replaceState(null, "", url);
    else globalThis.history.pushState(null, "", url);
  }
  return [search.get(key), set];
}
