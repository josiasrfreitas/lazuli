import { z } from "@lazuli/validators";

import type { ModuleParams } from "./module-address";
import { isAnalyticsModule, type AnalyticsModule } from "./modules";

/*
 * What the Analytics page remembers per person: the section last open and the period of each one.
 * Kept in this browser's local storage (`use-preferences.ts`); the application has no per-person
 * preference on the server yet.
 */

export type AnalyticsPreferences = {
  module: AnalyticsModule | null;
  /** Each section's period when last left. */
  addresses: Partial<Record<AnalyticsModule, ModuleParams>>;
};

export const DEFAULT_PREFERENCES: AnalyticsPreferences = {
  module: null,
  addresses: {},
};

const MAX_PARAM = 64;
const storedParam = z.string().max(MAX_PARAM).optional();
const storedAddress = z.object({ meses: storedParam });
const storedPreferences = z.object({
  module: z.string().nullish(),
  addresses: z.record(z.string(), z.unknown()).optional(),
});

/** The entries of a per-module record that name a module and pass `schema`; others are dropped. */
function perModule<Value>(
  record: z.infer<typeof storedPreferences>["addresses"],
  schema: z.ZodType<Value>,
): Partial<Record<AnalyticsModule, Value>> {
  const valid: Partial<Record<AnalyticsModule, Value>> = {};
  for (const [module, raw] of Object.entries(record ?? {})) {
    const parsed = schema.safeParse(raw);
    if (isAnalyticsModule(module) && parsed.success) valid[module] = parsed.data;
  }
  return valid;
}

/** Stored preferences, or the defaults when absent or malformed; unknown modules are dropped. */
export function parsePreferences(raw: string | null): AnalyticsPreferences {
  if (raw === null) return DEFAULT_PREFERENCES;
  try {
    const parsed = storedPreferences.safeParse(JSON.parse(raw));
    if (!parsed.success) return DEFAULT_PREFERENCES;
    const { module, addresses } = parsed.data;
    // A malformed entry of one module is dropped without losing the others.
    return {
      module: isAnalyticsModule(module) ? module : null,
      addresses: perModule(addresses, storedAddress),
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

/** The storage key of a person's preferences; nothing personal beyond the opaque user id. */
export function preferencesKey(personId: string): string {
  return `lazuli.analytics.v2:${personId}`;
}
