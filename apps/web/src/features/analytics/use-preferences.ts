"use client";

import { useCallback, useEffect, useState } from "react";

import { parsePreferences, preferencesKey, type AnalyticsPreferences } from "./preferences";

/*
 * The last section and the period of each one, per person, in this browser's local storage.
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

export type Loaded = { key: string; preferences: AnalyticsPreferences };

/** The preferences read for `key`, or null while what is held was read for another person. */
export function preferencesFor(loaded: Loaded | null, key: string): AnalyticsPreferences | null {
  return loaded?.key === key ? loaded.preferences : null;
}

/**
 * The person's preferences, or null until read. Held with the key they were read under, so when
 * the person changes in the same mount nothing of the previous person is returned meanwhile.
 */
export function useAnalyticsPreferences(
  personId: string,
): [AnalyticsPreferences | null, UpdatePreferences] {
  const key = preferencesKey(personId);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    setLoaded({ key, preferences: parsePreferences(read(key)) });
  }, [key]);
  const update = useCallback<UpdatePreferences>(
    (change) => {
      setLoaded((current) => {
        const base = current?.key === key ? current.preferences : parsePreferences(read(key));
        const next = change(base);
        write(key, next);
        return { key, preferences: next };
      });
    },
    [key],
  );
  return [preferencesFor(loaded, key), update];
}
