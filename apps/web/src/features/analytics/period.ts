import { z } from "@lazuli/validators";

import { MODULES, type AnalyticsModule, type ViewRead } from "./views";

/*
 * The period control of the Analytics page and what each read receives from it. Pedagógico reads
 * follow a semester; Financeiro reads follow a calendar year; position-of-today reads ignore it.
 * Today is the civil date in America/Sao_Paulo (`YYYY-MM-DD`), as the catalog computes it.
 */

export type AnalyticsPeriod = {
  /** Semester name, as `dashboard.pedagogicalPeriods` lists it; null means the current one. */
  semester: string | null;
  year: number;
};

/** What the page remembers per person, in local storage. */
export type AnalyticsPreferences = AnalyticsPeriod & { module: AnalyticsModule | null };

const YEAR_LENGTH = 4;
const MONTH_LENGTH = 7;
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;
/** Years offered by the control: the current one and these many before it. */
const PAST_YEARS = 5;

export function currentYear(today: string): number {
  return Number(today.slice(0, YEAR_LENGTH));
}

export function yearOptions(today: string): number[] {
  const year = currentYear(today);
  return Array.from({ length: PAST_YEARS + 1 }, (_slot, index) => year - index);
}

/** A catalog item's input, as `packages/api/src/catalog/input.ts` declares it. */
export type ReadInput = {
  period?: { semester: string } | { from: string; to: string };
  filters?: { [name: string]: string };
  groupBy?: string[];
  sort?: { column: string; direction: "asc" | "desc" };
  limit?: number;
};

/** The catalog input of one read for the chosen period (validated again by the server). */
export function readInput(
  read: ViewRead,
  { period, today }: { period: AnalyticsPeriod; today: string },
): ReadInput {
  const input: ReadInput = {};
  if (read.period === "semester" && period.semester !== null)
    input.period = { semester: period.semester };
  if (read.period === "year-months") {
    const last =
      period.year === currentYear(today) ? today.slice(0, MONTH_LENGTH) : `${period.year}-12`;
    input.period = { from: `${period.year}-01`, to: last };
  }
  if (read.period === "year-filter") input.filters = { ano: String(period.year) };
  if (read.groupBy !== undefined) input.groupBy = read.groupBy;
  if (read.sort !== undefined) input.sort = read.sort;
  if (read.limit !== undefined) input.limit = read.limit;
  return input;
}

const storedPreferences = z.object({
  module: z.string().nullish(),
  semester: z.string().nullish(),
  year: z.number().int().min(MIN_YEAR).max(MAX_YEAR),
});

/** Stored preferences, or null when absent or malformed; an unknown module or semester is dropped. */
export function parsePreferences(raw: string | null): AnalyticsPreferences | null {
  if (raw === null) return null;
  try {
    const parsed = storedPreferences.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    const { module, semester, year } = parsed.data;
    return {
      module: MODULES.find((candidate) => candidate === module) ?? null,
      semester: semester || null,
      year,
    };
  } catch {
    return null;
  }
}

/** The storage key of a person's preferences; nothing personal beyond the opaque user id. */
export function preferencesKey(personId: string): string {
  return `lazuli.analytics.v1:${personId}`;
}

/** The module shown: the remembered one when offered, the first offered otherwise. */
export function shownModule(
  remembered: AnalyticsModule | null,
  offered: readonly AnalyticsModule[],
): AnalyticsModule | null {
  return remembered !== null && offered.includes(remembered) ? remembered : (offered[0] ?? null);
}

/** The semester shown: the remembered one while it still exists, the current one otherwise. */
export function shownSemester(remembered: string | null, names: readonly string[]): string | null {
  return remembered !== null && names.includes(remembered) ? remembered : (names[0] ?? null);
}
