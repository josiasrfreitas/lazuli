"use client";

import type { StaffRole } from "@lazuli/auth/roles";
import { useCallback, useMemo, useSyncExternalStore } from "react";

import {
  defaultPreferences,
  normalizePins,
  parsePreferences,
  type HomePreferences,
} from "./preferences";

/*
 * Where a person's Início preferences live, behind one small interface. Today: this browser's
 * local storage, keyed by the person's opaque id (nothing else personal), so the choice survives
 * reloads but not another computer. Moving it to the server is the owner's decision: a store with
 * the same four methods over a tRPC procedure replaces `localPreferencesStore` and nothing else
 * changes. No migration was made for it.
 */

export type HomePreferencesStore = {
  read: (personId: string) => HomePreferences | null;
  write: (personId: string, preferences: HomePreferences) => void;
  clear: (personId: string) => void;
  subscribe: (personId: string, change: () => void) => () => void;
};

export function preferencesKey(personId: string): string {
  return `lazuli.inicio.v1:${personId}`;
}

const listeners = new Map<string, Set<() => void>>();

function notify(personId: string): void {
  for (const listener of listeners.get(personId) ?? []) listener();
}

export const localPreferencesStore: HomePreferencesStore = {
  read(personId) {
    try {
      return parsePreferences(globalThis.localStorage?.getItem(preferencesKey(personId)) ?? null);
    } catch {
      return null;
    }
  },
  write(personId, preferences) {
    try {
      globalThis.localStorage?.setItem(preferencesKey(personId), JSON.stringify(preferences));
    } catch {
      // Remembering is a convenience: the page keeps working with the choice for this visit.
    }
    notify(personId);
  },
  clear(personId) {
    try {
      globalThis.localStorage?.removeItem(preferencesKey(personId));
    } catch {
      // Nothing stored.
    }
    notify(personId);
  },
  subscribe(personId, change) {
    const set = listeners.get(personId) ?? new Set();
    set.add(change);
    listeners.set(personId, set);
    const storage = (event: StorageEvent): void => {
      if (event.key === preferencesKey(personId)) change();
    };
    globalThis.addEventListener?.("storage", storage);
    return () => {
      set.delete(change);
      globalThis.removeEventListener?.("storage", storage);
    };
  },
};

export type PreferencesHandle = {
  preferences: HomePreferences;
  /** Whether the person changed anything (otherwise the page shows the profile's defaults). */
  customized: boolean;
  update: (change: (current: HomePreferences) => HomePreferences) => void;
  restore: () => void;
};

/**
 * The person's preferences, or their profile's defaults until they change something. The value is
 * read through `useSyncExternalStore`, so every part of the page that uses it agrees, and another
 * tab's change arrives too. The server render sees the defaults.
 */
export function useHomePreferences({
  personId,
  role,
  store = localPreferencesStore,
}: {
  personId: string;
  role: StaffRole;
  store?: HomePreferencesStore;
}): PreferencesHandle {
  const subscribe = useCallback(
    (change: () => void) => store.subscribe(personId, change),
    [personId, store],
  );
  // The snapshot must be stable between calls: keep the serialized form and parse it once.
  const raw = useSyncExternalStore(
    subscribe,
    () => {
      const stored = store.read(personId);
      return stored === null ? null : JSON.stringify(stored);
    },
    () => null,
  );
  const defaults = useMemo(() => defaultPreferences(role), [role]);
  const stored = useMemo(() => (raw === null ? null : parsePreferences(raw, role)), [raw, role]);
  const preferences = stored ?? defaults;
  const update = useCallback(
    (change: (current: HomePreferences) => HomePreferences) => {
      store.write(personId, change(normalizePins(store.read(personId) ?? defaults, role)));
    },
    [defaults, personId, store, role],
  );
  const restore = useCallback(() => store.clear(personId), [personId, store]);
  return { preferences, customized: stored !== null, update, restore };
}
