"use client";

import { useCallback, useEffect, useState } from "react";

import { parsePreferences, preferencesKey, type AnalyticsPreferences } from "./layout";

/*
 * The last module and each module's card layout, per person, in this browser's local storage.
 * Read after mounting, so the server render and the first client render agree; `null` until then.
 * Storage failures (a private window, a full quota) fall back to the defaults silently. Moving
 * this to the server is a separate decision: nothing else would change but this hook.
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

export type UpdatePreferences = (
  change: (current: AnalyticsPreferences) => AnalyticsPreferences,
) => void;

export function useAnalyticsPreferences(
  personId: string,
): [AnalyticsPreferences | null, UpdatePreferences] {
  const key = preferencesKey(personId);
  const [preferences, setPreferences] = useState<AnalyticsPreferences | null>(null);
  useEffect(() => {
    setPreferences(parsePreferences(read(key)));
  }, [key]);
  const update = useCallback<UpdatePreferences>(
    (change) => {
      setPreferences((current) => {
        const next = change(current ?? parsePreferences(read(key)));
        write(key, next);
        return next;
      });
    },
    [key],
  );
  return [preferences, update];
}
