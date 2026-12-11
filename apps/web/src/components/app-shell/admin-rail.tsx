"use client";

import { useId, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import type { StaffIdentity } from "@lazuli/auth/server";

import { IntentLink } from "../intent-link";
import { AccountMenu } from "./account-menu";
import { AgendaNavGroup } from "./agenda-nav-group";
import { BrandSignature } from "./brand-signature";
import { matchesNavHref, navSectionsFor, type NavItem, type NavSection } from "./nav-items";
import styles from "./admin-rail.module.css";

/**
 * Administrative rail: always labelled, grouped by area, with the account on the brand row.
 * It sizes to the viewport and must not scroll at 1366×768 even with Agenda open (17 items,
 * four group labels and two Agenda children fit in ~730px). The teacher area keeps `Sidebar`.
 *
 * The gold attention dot is not drawn here: the shell has no pending-urgency data, and the
 * Início module owns that query.
 */
export function AdminRail({ identity }: { identity: StaffIdentity }): ReactNode {
  const pathname = usePathname();

  return (
    <aside
      data-navigation-surface=""
      data-slot="app-sidebar"
      data-variant="rail"
      className={styles.rail}
    >
      <div className={styles.brand}>
        <BrandSignature onNavy expanded />
        <AccountMenu identity={identity} />
      </div>
      <nav aria-label="Navegação principal" className={styles.nav}>
        {navSectionsFor(identity.role).map((section) => (
          <RailSection key={section.id} pathname={pathname} section={section} />
        ))}
      </nav>
    </aside>
  );
}

function RailSection({ pathname, section }: { pathname: string; section: NavSection }): ReactNode {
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
          <AgendaNavGroup key={item.href} item={item} pathname={pathname} rail />
        ) : (
          <RailLink item={item} key={item.href} pathname={pathname} />
        ),
      )}
    </div>
  );
}

function RailLink({ item, pathname }: { item: NavItem; pathname: string }): ReactNode {
  const { href, icon: Icon, label } = item;
  const active = matchesNavHref({ href, pathname });
  // Keep speculative rail requests off the critical path when opening a teacher record.
  const NavLink =
    pathname === "/professores" || pathname.startsWith("/professores/") ? IntentLink : Link;

  return (
    <NavLink aria-current={active ? "page" : undefined} className={styles.item} href={href}>
      <Icon aria-hidden="true" />
      <span>{label}</span>
    </NavLink>
  );
}
