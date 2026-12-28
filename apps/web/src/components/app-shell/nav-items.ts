import copyPt from "../../i18n/pt";
import {
  type LucideIcon,
  Blocks,
  ChartNoAxesCombined,
  CalendarRange,
  CalendarDays,
  BookOpen,
  DollarSign,
  FileText,
  GraduationCap,
  Home,
  History,
  Users,
  UserRoundPlus,
} from "lucide-react";
import type { StaffRole } from "@lazuli/auth/roles";
import { FORMATION_PATH } from "~/features/class-formation/links";
import { canAccess, isAdministrativeRole } from "~/lib/access";
import { pageAccessFor } from "~/lib/page-access";

/**
 * Single source of which screens each role can open. The sidebar and the command palette render
 * from it, and the home route redirects by it. An item is shown by its page's entry in
 * `PAGE_ACCESS`, the rule the page guard applies, so a link never points a profile at `/403`.
 * Ajustes is personal as well as the school's, so it opens from the account menu instead.
 */

export type NavItem = {
  href: string;
  label: string;
  accessibleLabel?: string;
  icon: LucideIcon;
  children?: readonly { href: string; label: string; icon: LucideIcon }[];
};

export type NavSection = {
  id: string;
  label: string | null;
  items: readonly NavItem[];
};

export type NavBreadcrumb = { section: string; page: string };

/*
 * Only what exists today. Sections grow with shipped verticals instead of
 * promising screens that are not built (IA: navigation model).
 */
export const NAV_SECTIONS: readonly NavSection[] = [
  {
    id: "primary",
    label: null,
    items: [
      { href: "/", label: copyPt.home, icon: Home },
      {
        href: "/analytics",
        label: copyPt.analytics,
        icon: ChartNoAxesCombined,
      },
    ],
  },
  {
    id: "pedagogico",
    label: copyPt.academics,
    items: [
      { href: "/alunos", label: copyPt.students, icon: Users },
      {
        href: "/professores",
        label: copyPt.teachers,
        icon: GraduationCap,
      },
      { href: "/turmas", label: copyPt.classes, icon: BookOpen },
      { href: FORMATION_PATH, label: copyPt.classSetup, icon: Blocks },
      {
        href: "/aulas",
        label: copyPt.schedule,
        children: [
          { href: "/aulas", label: copyPt.lessons, icon: BookOpen },
          { href: "/aulas?visao=academico", label: copyPt.calendar, icon: CalendarDays },
        ],
        icon: CalendarRange,
      },
      {
        href: "/estagios",
        label: copyPt.stages,
        icon: BookOpen,
      },
    ],
  },
  {
    id: "comercial",
    label: copyPt.salesPeople,
    items: [
      {
        href: "/colaboradores",
        label: copyPt.staff,
        icon: Users,
      },
      {
        href: "/interessados",
        label: copyPt.leads,
        icon: UserRoundPlus,
      },
    ],
  },
  {
    id: "financeiro",
    label: copyPt.finance,
    items: [
      {
        href: "/contratos",
        label: copyPt.enrollments,
        icon: FileText,
      },
      {
        href: "/recebiveis",
        label: copyPt.receivables,
        icon: DollarSign,
      },
      {
        href: "/despesas",
        label: copyPt.expenses,
        icon: FileText,
      },
      {
        href: "/parcelas-a-pagar",
        label: copyPt.payables,
        icon: DollarSign,
      },
    ],
  },
  {
    id: "sistema",
    label: copyPt.system,
    items: [
      {
        href: "/atividades",
        label: copyPt.activityLog,
        icon: History,
      },
    ],
  },
];

export function navItemsFor(role: StaffRole): NavItem[] {
  return navSectionsFor(role).flatMap((section) => section.items);
}

/** Empty sections disappear when none of their items are available to a role. */
export function navSectionsFor(role: StaffRole): NavSection[] {
  if (role === "TEACHER")
    return [
      {
        id: "professor",
        label: null,
        items: [
          { href: "/professor", label: copyPt.home, icon: Home },
          {
            href: "/professor/agenda",
            label: copyPt.schedule,
            icon: CalendarRange,
          },
          { href: "/professor/turmas", label: copyPt.classes, icon: BookOpen },
          { href: "/professor/alunos", label: copyPt.students, icon: Users },
          { href: "/avaliacoes", label: copyPt.grades, icon: GraduationCap },
          {
            href: "/professor/acompanhamento",
            label: copyPt.incidents,
            icon: History,
          },
          {
            href: "/professor/analytics",
            label: copyPt.indicators,
            icon: ChartNoAxesCombined,
          },
        ],
      },
    ];
  return NAV_SECTIONS.flatMap((section) => {
    const items = section.items.filter((item) => {
      const access = pageAccessFor(item.href);
      return access !== null && canAccess(role, access);
    });

    return items.length === 0 ? [] : [{ ...section, items }];
  });
}

/** Class formation is under Turmas in the address and an item of its own in the menu. */
const isFormation = (pathname: string): boolean =>
  pathname === FORMATION_PATH || pathname.startsWith(`${FORMATION_PATH}/`);

/** The class formation pages draw their own path, next to their title. */
export const drawsOwnPath = isFormation;

export function matchesNavHref(input: MatchesNavHrefInput): boolean {
  if (input.href === "/turmas" && isFormation(input.pathname)) return false;
  if (input.href === "/professor") return input.pathname === input.href;
  return input.href === "/"
    ? input.pathname === input.href
    : input.pathname === input.href || input.pathname.startsWith(`${input.href}/`);
}

/** Breadcrumb for a grouped page; primary items and unauthorized routes have none. */
export function navBreadcrumbFor(pathname: string, role: StaffRole): NavBreadcrumb | null {
  for (const section of navSectionsFor(role)) {
    if (section.label === null) {
      continue;
    }

    const page = section.items.find((item) => matchesNavHref({ href: item.href, pathname }));
    if (page !== undefined) {
      return { section: section.label, page: page.label };
    }
  }

  return null;
}

/** Administrative home or the role workspace; null when no workspace is enabled. */
export function homeHrefFor(role: StaffRole): string | null {
  if (isAdministrativeRole(role)) return "/";
  const vertical = navItemsFor(role).find((item) => item.href !== "/");

  return vertical?.href ?? null;
}

/** Child pages return to their source when it is an accessible app route. */
export function navReturnFor({
  pathname,
  role,
  back,
}: NavReturnForInput): { href: string; label: string } | null {
  const parent = navItemsFor(role).find(
    (item) => item.href !== "/" && pathname.startsWith(`${item.href}/`),
  );
  if (!parent) return null;
  return (
    returnDestination({ back, parent, items: navItemsFor(role) }) ?? {
      href: parent.href,
      label: parent.label,
    }
  );
}

function formationReturn(url: URL, items: NavItem[]): { href: string; label: string } | null {
  return items.some(({ href }) => href === FORMATION_PATH)
    ? { href: `${url.pathname}${url.search}`, label: copyPt.classSetup }
    : null;
}

function returnDestination({
  back,
  parent,
  items,
}: {
  back: string | null;
  parent: NavItem;
  items: NavItem[];
}): { href: string; label: string } | null {
  if (!back?.startsWith("/") || back.startsWith("//")) return null;
  let url: URL;
  try {
    url = new URL(back, "https://lazuli.local");
  } catch {
    return null;
  }
  if (url.origin !== "https://lazuli.local") return null;
  if (isFormation(url.pathname)) return formationReturn(url, items);
  const item = items.find(
    (candidate) =>
      candidate.href === url.pathname ||
      (candidate.href !== parent.href &&
        ["/alunos", "/professores", "/turmas"].includes(candidate.href) &&
        url.pathname.startsWith(`${candidate.href}/`) &&
        url.pathname.slice(candidate.href.length + 1).split("/").length === 1),
  );
  if (!item) return null;
  const detailLabel: Record<string, string> = {
    "/alunos": copyPt.student,
    "/professores": copyPt.teacher,
    "/turmas": copyPt.class,
  };
  return {
    href: `${url.pathname}${url.search}`,
    label: item.href === url.pathname ? item.label : (detailLabel[item.href] ?? item.label),
  };
}

type MatchesNavHrefInput = { href: string; pathname: string };
type NavReturnForInput = { pathname: string; role: StaffRole; back: string | null };
