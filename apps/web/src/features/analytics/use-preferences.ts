"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { parsePreferences, preferencesKey, type AnalyticsPreferences } from "./period";

/*
 * The last module and period per person, in this browser's local storage. Read after mounting, so
 * the server render and the first client render agree; `null` until then. Storage failures (a
 * private window, a full quota) fall back to the defaults silently.
 */

function read(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(key: string, value: AnalyticsPreferences): void {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // Remembering is a convenience; the page works without it.
  }
}

export function useAnalyticsPreferences({
  personId,
  fallback,
}: {
  personId: string;
  fallback: AnalyticsPreferences;
}): [AnalyticsPreferences | null, (next: Partial<AnalyticsPreferences>) => void] {
  const key = preferencesKey(personId);
  const [preferences, setPreferences] = useState<AnalyticsPreferences | null>(null);
  // The fallback only seeds the first read; a later render must not reset the person's choice.
  const seed = useRef(fallback);
  useEffect(() => {
    setPreferences(parsePreferences(read(key)) ?? seed.current);
  }, [key]);
  const update = useCallback(
    (next: Partial<AnalyticsPreferences>) => {
      setPreferences((current) => {
        const merged = { ...(current ?? seed.current), ...next };
        write(key, merged);
        return merged;
      });
    },
    [key],
  );
  return [preferences, update];
}
