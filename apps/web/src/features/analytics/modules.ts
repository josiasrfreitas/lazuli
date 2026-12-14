import copyPt from "../../i18n/pt";
import { hasCapability, isAdministrativeRole } from "@lazuli/auth/capabilities";
import type { StaffRole } from "@lazuli/auth/roles";

/*
 * The modules of the single Analytics page (issue #365) and who may open each one. The page, the
 * command palette and the redirects of the former pages all read this file.
 *
 * - Pedagógico and Comercial open to every administrative profile, as `/pedagogico/analytics` and
 *   `/comercial/analytics` did. Their procedures narrow the parts that need a capability (the
 *   teacher cut, the contract closings), and the module bodies leave those parts out.
 * - Financeiro opens to a profile holding school-level billing (`revenue-totals`, the former
 *   `/financeiro`) or one payer's receivables (`contracts-receivables`). Without billing it shows
 *   only the oldest overdue installments card and a pointer to Receivables; the overdue students
 *   panel stays with billing, as on the former `/financeiro`.
 */

export const ANALYTICS_MODULES = ["pedagogico", "financeiro", "comercial"] as const;
export type AnalyticsModule = (typeof ANALYTICS_MODULES)[number];

export const MODULE_LABEL: Record<AnalyticsModule, string> = {
  pedagogico: copyPt.academics,
  financeiro: copyPt.finance,
  comercial: copyPt.sales,
};

/** The module's former page title: what the command palette and assistive text call it. */
export const MODULE_TITLE: Record<AnalyticsModule, string> = {
  pedagogico: copyPt.academicAnalytics,
  financeiro: copyPt.financialAnalytics,
  comercial: copyPt.commercialAnalytics,
};

/** Whether `role` may open `module`; teachers keep their own analytics under `/professor`. */
export function canOpenModule(role: StaffRole, module: AnalyticsModule): boolean {
  if (!isAdministrativeRole(role)) return false;
  if (module !== "financeiro") return true;
  return hasCapability(role, "revenue-totals") || hasCapability(role, "contracts-receivables");
}

/** The modules `role` may open, in the page's fixed order. */
export function modulesFor(role: StaffRole): AnalyticsModule[] {
  return ANALYTICS_MODULES.filter((module) => canOpenModule(role, module));
}

export function isAnalyticsModule(value: string | null | undefined): value is AnalyticsModule {
  return ANALYTICS_MODULES.some((module) => module === value);
}

/**
 * The module shown: the one in the address when offered, else the remembered one when offered,
 * else the first offered. `null` when the profile may open none.
 */
export function shownModule({
  requested,
  remembered,
  offered,
}: {
  requested: string | null;
  remembered: AnalyticsModule | null;
  offered: readonly AnalyticsModule[];
}): AnalyticsModule | null {
  if (isAnalyticsModule(requested) && offered.includes(requested)) return requested;
  if (remembered !== null && offered.includes(remembered)) return remembered;
  return offered[0] ?? null;
}

/** The address of a module; other parameters belong to the module they were set for. */
export function analyticsHref(module: AnalyticsModule): string {
  return `/analytics?modulo=${module}`;
}

/** The former pages, now redirected to their module. */
export const LEGACY_ANALYTICS_PAGES = {
  "/pedagogico/analytics": "pedagogico",
  "/financeiro": "financeiro",
  "/comercial/analytics": "comercial",
} as const satisfies Record<string, AnalyticsModule>;

export type LegacyAnalyticsPage = keyof typeof LEGACY_ANALYTICS_PAGES;

type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

/**
 * Where a former page now lives: `/analytics` with its module, keeping every parameter it was
 * opened with (`secao`, `demo`, `periodo`, `ano`) so a saved link opens the same subject.
 */
export function legacyAnalyticsHref(page: LegacyAnalyticsPage, search: SearchParams): string {
  const params = new URLSearchParams();
  params.set("modulo", LEGACY_ANALYTICS_PAGES[page]);
  for (const [key, value] of Object.entries(search)) {
    if (key === "modulo" || value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) params.append(key, item);
  }
  return `/analytics?${params.toString()}`;
}
