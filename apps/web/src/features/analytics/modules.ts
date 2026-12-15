import copyPt from "../../i18n/pt";
import { hasCapability, isAdministrativeRole } from "@lazuli/auth/capabilities";
import type { StaffRole } from "@lazuli/auth/roles";

/*
 * The sections of the single Analytics page (issue #365) and who may open each one. The page, the
 * command palette and the redirects of the former pages all read this file.
 *
 * - Dinheiro (`financeiro`) comes first, for a profile holding school-level billing
 *   (`revenue-totals`): every block of it is a total of the school. One payer's debt stays in
 *   Recebíveis.
 * - The others count people and classes, and open to every administrative profile.
 */

export const ANALYTICS_MODULES = ["financeiro", "alunos", "turmas", "captacao", "aula"] as const;
export type AnalyticsModule = (typeof ANALYTICS_MODULES)[number];

export const MODULE_LABEL: Record<AnalyticsModule, string> = {
  financeiro: copyPt.analyticsMoney,
  alunos: copyPt.analyticsStudents,
  turmas: copyPt.analyticsPlaces,
  captacao: copyPt.blocksLeads,
  aula: copyPt.analyticsClassroom,
};

/** What the command palette and the tab's tooltip call the section, away from the page's title. */
export const MODULE_TITLE: Record<AnalyticsModule, string> = {
  financeiro: copyPt.financialAnalytics,
  alunos: copyPt.analyticsStudentsTitle,
  turmas: copyPt.analyticsPlacesTitle,
  captacao: copyPt.analyticsLeadsTitle,
  aula: copyPt.analyticsClassroomTitle,
};

/** Whether `role` may open `module`; teachers keep their own analytics under `/professor`. */
export function canOpenModule(role: StaffRole, module: AnalyticsModule): boolean {
  if (!isAdministrativeRole(role)) return false;
  if (module !== "financeiro") return true;
  return hasCapability(role, "revenue-totals");
}

/** The modules `role` may open, in the page's fixed order. */
export function modulesFor(role: StaffRole): AnalyticsModule[] {
  return ANALYTICS_MODULES.filter((module) => canOpenModule(role, module));
}

export function isAnalyticsModule(value: string | null | undefined): value is AnalyticsModule {
  return ANALYTICS_MODULES.some((module) => module === value);
}

/** Where the subjects of the former Pedagógico are now; its others are about the classroom. */
const FORMER_SUBJECTS: Readonly<Record<string, AnalyticsModule>> = {
  permanencia: "alunos",
  espera: "turmas",
};

/** The section an address asks for, with the names the former three modules had. */
export function requestedModule(search: Pick<URLSearchParams, "get">): string | null {
  const requested = search.get("modulo");
  if (requested === "comercial") return "captacao";
  if (requested !== "pedagogico") return requested;
  return FORMER_SUBJECTS[search.get("secao") ?? ""] ?? "aula";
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

/** The former pages, now redirected to the section that took their place. */
export const LEGACY_ANALYTICS_PAGES = {
  "/pedagogico/analytics": "pedagogico",
  "/financeiro": "financeiro",
  "/comercial/analytics": "comercial",
} as const;

export type LegacyAnalyticsPage = keyof typeof LEGACY_ANALYTICS_PAGES;

type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

/** Where a former page now lives; its subject (`secao`) says which section answers it. */
export function legacyAnalyticsHref(page: LegacyAnalyticsPage, search: SearchParams): string {
  const subject = search.secao;
  const params = new URLSearchParams({ modulo: LEGACY_ANALYTICS_PAGES[page] });
  if (typeof subject === "string") params.set("secao", subject);
  return `/analytics?modulo=${requestedModule(params)}`;
}
