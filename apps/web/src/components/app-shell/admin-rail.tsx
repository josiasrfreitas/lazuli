"use client";

import { useEffect, useId, useState, type ReactElement, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import type { StaffIdentity } from "@lazuli/auth/server";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@lazuli/ui";

import { IntentLink } from "../intent-link";
import { AccountMenu } from "./account-menu";
import { AgendaNavGroup } from "./agenda-nav-group";
import { BrandSignature } from "./brand-signature";
import { matchesNavHref, navSectionsFor, type NavItem, type NavSection } from "./nav-items";
import styles from "./admin-rail.module.css";

/** Matches the CSS breakpoint where the rail shows its labels (Tailwind `xl`). */
const WIDE_RAIL = "(min-width: 1280px)";

/**
 * Administrative rail. From 1280px it is labelled and grouped by area, with the account on the
 * brand row; from 640px to 1279px it collapses to icons with tooltips (the account moves to the
 * top bar and Agenda opens as a flyout); below 640px the top bar menu takes over. The brand row
 * stays fixed and only the item list scrolls, in windows shorter than the measured floor.
 *
 * The gold attention dot is not drawn here: the shell has no pending-urgency data, and the
 * Início module owns that query. The teacher area keeps `Sidebar`.
 */
export function AdminRail({ identity }: { identity: StaffIdentity }): ReactNode {
  const pathname = usePathname();
  const wide = useWideRail();

  return (
    <aside
      data-navigation-surface=""
      data-slot="app-sidebar"
      data-variant="rail"
      className={styles.rail}
    >
      <div className={styles.brand}>
        <BrandSignature onNavy expanded />
        <div className={styles.account}>
          <AccountMenu identity={identity} />
        </div>
      </div>
      <nav aria-label="Navegação principal" className={styles.nav}>
        {navSectionsFor(identity.role).map((section) => (
          <RailSection key={section.id} pathname={pathname} section={section} wide={wide} />
        ))}
      </nav>
    </aside>
  );
}

function useWideRail(): boolean {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const query = globalThis.matchMedia(WIDE_RAIL);
    const update = (): void => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return wide;
}

function RailSection({
  pathname,
  section,
  wide,
}: {
  pathname: string;
  section: NavSection;
  wide: boolean;
}): ReactNode {
  const labelId = useId();

  return (
    <div
      aria-labelledby={section.label === null ? undefined : labelId}
      className={styles.group}
      role="group"
    >
      {section.label === null ? null : (
        <p className={styles.groupLabel} id={labelId}>
          {section.label}
        </p>
      )}
      {section.items.map((item) =>
        item.children ? (
          <div key={item.href}>
            <div className={styles.wideOnly}>
              <AgendaNavGroup item={item} pathname={pathname} rail />
            </div>
            <div className={styles.narrowOnly}>
              <AgendaFlyout item={item} pathname={pathname} />
            </div>
          </div>
        ) : (
          <RailLink item={item} key={item.href} pathname={pathname} wide={wide} />
        ),
      )}
    </div>
  );
}

function RailLink({
  item,
  pathname,
  wide,
}: {
  item: NavItem;
  pathname: string;
  wide: boolean;
}): ReactNode {
  const { href, icon: Icon, label } = item;
  const active = matchesNavHref({ href, pathname });
  // Keep speculative rail requests off the critical path when opening a teacher record.
  const NavLink =
    pathname === "/professores" || pathname.startsWith("/professores/") ? IntentLink : Link;

  return (
    <Tooltip disabled={wide}>
      <TooltipTrigger
        delay={150}
        render={
          <NavLink aria-current={active ? "page" : undefined} className={styles.item} href={href} />
        }
      >
        <Icon aria-hidden="true" />
        <span className={styles.label}>{label}</span>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

/** Collapsed Agenda: an icon button that opens its destinations beside the rail. */
function AgendaFlyout({ item, pathname }: { item: NavItem; pathname: string }): ReactElement {
  const query = useSearchParams();
  const [open, setOpen] = useState(false);
  const academic = query.get("visao") === "academico";
  const active = pathname === item.href;
  const Icon = item.icon;
  useEffect(() => setOpen(false), [pathname, academic]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={item.label}
        title={item.label}
        className={styles.item}
        data-child-active={active}
        render={<button type="button" />}
      >
        <Icon aria-hidden="true" />
        <span className={styles.label}>{item.label}</span>
      </PopoverTrigger>
      <PopoverContent side="right" align="start" size="menu" aria-label={item.label}>
        <div className={styles.flyout}>
          <p className={styles.flyoutTitle}>{item.label}</p>
          {item.children?.map((child) => (
            <Link
              key={child.href}
              href={child.href}
              data-menu-item
              aria-current={
                active && academic === child.href.includes("visao=academico") ? "page" : undefined
              }
              onClick={() => setOpen(false)}
            >
              <child.icon aria-hidden="true" />
              <span>{child.label}</span>
            </Link>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
