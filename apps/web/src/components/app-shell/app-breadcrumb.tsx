"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement, ReactNode, MouseEvent } from "react";
import { ArrowLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams, type ReadonlyURLSearchParams } from "next/navigation";
import type { StaffRole } from "@lazuli/auth/server";
import {
  openSettingsSection,
  SETTINGS_SECTION_LABELS,
  settingsSectionsFor,
} from "~/features/settings/sections";
import { drawsOwnPath, navBreadcrumbFor, navReturnFor } from "./nav-items";
import { parseAsBoolean, parseAsInteger, parseAsString, useQueryStates } from "nuqs";

export function AppBreadcrumb({ role }: AppBreadcrumbInput): ReactNode {
  const pathname = usePathname();
  if (drawsOwnPath(pathname)) return null;
  return pathname === "/ajustes" ? (
    <SettingsBreadcrumb role={role} />
  ) : (
    <NavigationBreadcrumb role={role} />
  );
}

function NavigationBreadcrumb({ role }: AppBreadcrumbInput): ReactNode {
  const pathname = usePathname();
  const params = useSearchParams();
  const breadcrumb = navBreadcrumbFor(pathname, role);
  const parent = navReturnFor({ pathname, role, back: params.get(BACK_QUERY_PARAMETER) });

  if (breadcrumb === null) {
    return null;
  }

  if (parent && pathname === "/turmas/formacao")
    return (
      <div className="min-w-0">
        <div id="formation-detail-breadcrumb" className="peer empty:hidden" />
        <div className="peer-[:not(:empty)]:hidden">
          <ReturnBreadcrumb parent={parent} page="Formação de turmas" />
        </div>
      </div>
    );
  if (parent) return <ReturnBreadcrumb parent={parent} page="Detalhes" />;
  if (
    pathname === "/aulas" &&
    params.get("visao") === "academico" &&
    (params.get("mes") || (params.get("agenda") === "true" && params.get("data")))
  ) {
    return <AcademicCalendarBreadcrumb params={params} />;
  }
  return (
    <PageBreadcrumb
      page={breadcrumbLabel({ pathname, params, page: breadcrumb.page })}
      section={breadcrumb.section}
    />
  );
}

function PageBreadcrumb({ section, page }: { section: string; page: string }): ReactElement {
  return (
    <nav aria-label={copyPt.breadcrumb} className="min-w-0">
      <ol className="flex min-w-0 items-center gap-2 text-caption">
        <li className="hidden text-muted-foreground sm:block">{section}</li>
        <li aria-hidden="true" className="hidden text-border-strong sm:block">
          <ChevronRight className="size-3.5" />
        </li>
        <li aria-current="page" className="min-w-0 truncate font-semibold text-foreground">
          {page}
        </li>
      </ol>
    </nav>
  );
}

/** Ajustes opens from the account menu, so its path comes from the open section. */
function SettingsBreadcrumb({ role }: AppBreadcrumbInput): ReactElement {
  const section = useSearchParams().get("secao");
  const open = openSettingsSection(section, settingsSectionsFor(role));
  return <PageBreadcrumb page={SETTINGS_SECTION_LABELS[open]} section={copyPt.settings} />;
}

type AppBreadcrumbInput = { role: StaffRole };

const BACK_QUERY_PARAMETER = "voltar";

function useCalendarBreadcrumb(params: ReadonlyURLSearchParams): CalendarBreadcrumbModel {
  const [, setCalendarLocation] = useQueryStates(
    {
      ano: parseAsInteger,
      mes: parseAsInteger,
      data: parseAsString,
      agenda: parseAsBoolean,
      periodo: parseAsString,
    },
    { history: "push" },
  );
  const { year, month } = calendarCoordinates(params);
  const monthLabel = new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 1)));
  const daily = calendarDailyDate(params);
  const returnYear = year;
  const href = `/aulas?visao=academico&ano=${returnYear}${daily ? `&mes=${month}` : ""}`;
  const parent = daily ? monthLabel : formatMessage(copyPt.formatAcademicCalendar, year);
  function onClick(event: MouseEvent<HTMLAnchorElement>): void {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    void setCalendarLocation({
      ano: returnYear,
      periodo: null,
      mes: daily ? month : null,
      data: null,
      agenda: null,
    });
  }
  return { href, parent, daily, monthLabel, onClick };
}

type CalendarBreadcrumbModel = {
  href: string;
  parent: string;
  daily: string | false | null;
  monthLabel: string;
  onClick: (event: MouseEvent<HTMLAnchorElement>) => void;
};
function AcademicCalendarBreadcrumb({ params }: { params: ReadonlyURLSearchParams }): ReactElement {
  const { href, parent, daily, monthLabel, onClick } = useCalendarBreadcrumb(params);
  return (
    <nav aria-label={copyPt.calendarNavigation} className="min-w-0">
      <ol className="flex min-w-0 items-center gap-2 text-caption">
        <li className="shrink-0 sm:shrink">
          <Link
            href={href}
            scroll={false}
            prefetch={false}
            onClick={onClick}
            aria-label={formatMessage(copyPt.formatBackTo, parent)}
            className="flex min-h-11 items-center gap-2 rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:shadow-focus"
          >
            <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
            <span className="hidden truncate sm:inline">{parent}</span>
          </Link>
        </li>
        <li aria-hidden="true" className="hidden text-border-strong sm:block">
          <ChevronRight className="size-3.5" />
        </li>
        <li aria-current="page" className="min-w-0 truncate font-semibold text-foreground">
          {daily ? formatMessage(copyPt.formatDay, Number(daily.slice(-DAY_LENGTH))) : monthLabel}
        </li>
      </ol>
    </nav>
  );
}

type ReturnBreadcrumbProps = {
  page: string;
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
  parent: { href: string; label: string };
};
export function ReturnBreadcrumb(props: ReturnBreadcrumbProps): ReactElement {
  return (
    <nav aria-label={copyPt.pageNavigation} className="min-w-0">
      <ol className="flex min-w-0 items-center gap-3 text-caption">
        <li className="min-w-0">
          <Link
            href={props.parent.href}
            {...(props.onClick && { onClick: props.onClick })}
            aria-label={formatMessage(copyPt.formatBackTo, props.parent.label)}
            className="flex min-h-11 items-center gap-2 rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:shadow-focus"
          >
            <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
            <span className="truncate">{props.parent.label}</span>
          </Link>
        </li>
        <li aria-hidden="true" className="hidden text-border-strong sm:block">
          <ChevronRight className="size-3.5" />
        </li>
        <li aria-current="page" className="hidden min-w-0 truncate font-semibold sm:block">
          {props.page}
        </li>
      </ol>
    </nav>
  );
}

function breadcrumbLabel({
  pathname,
  params,
  page,
}: {
  pathname: string;
  params: ReadonlyURLSearchParams;
  page: string;
}): string {
  if (pathname !== "/aulas") return page;
  return params.get("visao") === "academico" ? copyPt.academicCalendarTitle : copyPt.lessonSchedule;
}

const MIN_YEAR = 2000;
const MAX_YEAR = 2100;
const MONTHS_PER_YEAR = 12;
const MONTH_START = 5;
const MONTH_END = 7;
const DAY_LENGTH = 2;

function calendarCoordinates(params: ReadonlyURLSearchParams): { year: number; month: number } {
  const currentYear = Number(
    new Intl.DateTimeFormat("en", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
    }).format(new Date()),
  );
  const year = Math.min(MAX_YEAR, Math.max(MIN_YEAR, Number(params.get("ano")) || currentYear));
  const month = Math.min(
    MONTHS_PER_YEAR,
    Math.max(
      1,
      Number(params.get("mes") ?? params.get("data")?.slice(MONTH_START, MONTH_END)) || 1,
    ),
  );
  return { year, month };
}

function calendarDailyDate(params: ReadonlyURLSearchParams): string | false | null {
  return params.get("agenda") === "true" && params.get("data");
}
