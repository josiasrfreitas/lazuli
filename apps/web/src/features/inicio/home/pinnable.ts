"use client";

/*
 * THE adapter between the Início and the Analytics registry (issue #365). Every other file of the
 * Início reads views through this one: when the Analytics rework exports its own registry of cards
 * (branch `analytics-unico`), only this file changes.
 *
 * Today the registry is `analytics/views.ts` (block specifications over trusted catalog items) and
 * its reads run through `analytics/use-view-results.ts` (`catalog.run`, the person's own session).
 */

import copyPt from "../../../i18n/pt";
import { hasCapability, type Capability } from "@lazuli/auth/capabilities";
import type { StaffRole } from "@lazuli/auth/roles";
import { formatMessage } from "../../../i18n/format-message";
import { trpc } from "~/lib/trpc";

import { allEmpty, type Block, type Results } from "../../catalog-blocks/spec";
import { readInput, type AnalyticsPeriod } from "../../analytics/period";
import { useViewResults, type ViewResults } from "../../analytics/use-view-results";
import {
  MODULE_LABEL,
  offeredViews,
  VIEWS,
  type AnalyticsModule,
  type AnalyticsView,
  type ListedItem,
} from "../../analytics/views";
import { spreadsheetRequest } from "../../analytics/spreadsheet-seam";
import type { CatalogExportRequest } from "../../../components/catalog-export-button";

export type PinnableView = {
  id: string;
  module: AnalyticsModule;
  moduleLabel: string;
  title: string;
  caption: string;
  blocks: readonly Block[];
  /** Whether its reads follow the chosen semester or year (otherwise: today's position). */
  periodKind: "semester" | "year" | "today";
  /** Numeric columns that identify a row, per result id, ignored when deciding it is empty. */
  keys: Readonly<Record<string, readonly string[]>>;
};

function periodKind(view: AnalyticsView): PinnableView["periodKind"] {
  const kinds = new Set(Object.values(view.reads).map((read) => read.period));
  if (kinds.has("semester")) return "semester";
  if (kinds.has("year-months") || kinds.has("year-filter")) return "year";
  return "today";
}

function toPinnable(view: AnalyticsView): PinnableView {
  return {
    id: view.id,
    module: view.module,
    moduleLabel: MODULE_LABEL[view.module],
    title: view.title,
    caption: view.caption,
    blocks: view.blocks,
    periodKind: periodKind(view),
    keys: Object.fromEntries(Object.entries(view.reads).map(([id, read]) => [id, read.keys ?? []])),
  };
}

export const ALL_PINNABLE: readonly PinnableView[] = VIEWS.map((view) => toPinnable(view));

export function pinnableById(id: string): PinnableView | undefined {
  return ALL_PINNABLE.find((view) => view.id === id);
}

/** The views the person's listing allows, from `catalog.list` (never a role check here). */
export function offeredPinnable(listing: readonly ListedItem[]): PinnableView[] {
  return offeredViews(listing).map((view) => toPinnable(view));
}

/** The catalog items a view reads, for an access decision made from the listing. */
export function itemsOf(id: string): string[] {
  const view = VIEWS.find((candidate) => candidate.id === id);
  return view ? Object.values(view.reads).map((read) => read.key) : [];
}

const LISTING_STALE_MS = 300_000;

export type ListingItem = ListedItem & { requires: readonly Capability[] };

/** `catalog.list`: which items the person may run (the same for every profile but `allowed`). */
export function useListing(enabled = true): ListingItem[] | undefined {
  const listing = trpc.catalog.list.useQuery(undefined, { enabled, staleTime: LISTING_STALE_MS });
  return listing.data?.items;
}

/**
 * The listing as a narrower role would get it: an item stays allowed only if the role also holds
 * every capability it requires. For a SYSTEM_ADMIN's profile preview, so the page never even
 * requests a view the previewed role could not read (nothing fetched is hidden afterwards).
 */
export function listingFor(listing: readonly ListingItem[], role: StaffRole): ListedItem[] {
  return listing.map((item) => ({
    key: item.key,
    allowed: item.allowed && item.requires.every((capability) => hasCapability(role, capability)),
  }));
}

export type PinPeriod = AnalyticsPeriod;

/** Runs a view's reads for the period; unknown ids load nothing. */
export function usePinnedViewResults({
  id,
  period,
  today,
}: {
  id: string;
  period: PinPeriod;
  today: string;
}): ViewResults {
  const view = VIEWS.find((candidate) => candidate.id === id) ?? EMPTY_VIEW;
  return useViewResults({ view, period, today });
}

const EMPTY_VIEW: AnalyticsView = {
  id: "",
  module: "pedagogico",
  title: "",
  caption: "",
  reads: {},
  blocks: [],
};

export function viewIsEmpty(view: PinnableView, results: Results): boolean {
  return allEmpty(results, view.keys);
}

/** The spreadsheet of a pinned view, as the Analytics page builds it; null when not offered. */
export function viewExport({
  id,
  period,
  today,
  data,
}: {
  id: string;
  period: PinPeriod;
  today: string;
  data: ViewResults;
}): CatalogExportRequest | null {
  const view = VIEWS.find((candidate) => candidate.id === id);
  return view ? spreadsheetRequest({ view, period, today, data }) : null;
}

/** "Semestre 2026.2", "2026 até hoje", "Posição de hoje": what a pinned view covers. */
export function periodLabel(
  view: PinnableView,
  { semester, year, currentYear }: { semester: string | null; year: number; currentYear: number },
): string {
  if (view.periodKind === "semester")
    return semester === null
      ? copyPt.analyticsCurrentSemester
      : formatMessage(copyPt.analyticsSemester, semester);
  if (view.periodKind === "year")
    return year === currentYear
      ? formatMessage(copyPt.analyticsYearToDate, year)
      : formatMessage(copyPt.analyticsYear, year);
  return copyPt.analyticsAsOfToday;
}

export { readInput };
