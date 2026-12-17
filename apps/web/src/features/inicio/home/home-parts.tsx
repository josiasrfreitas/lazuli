"use client";

import copyPt from "../../../i18n/pt";
import type { StaffRole } from "@lazuli/auth/roles";
import { cn } from "@lazuli/ui/lib/utils";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { ReactElement } from "react";

import motion from "../../catalog-blocks/motion.module.css";
import { shortcutsFor } from "./shortcuts";
import styles from "./home.module.css";

/* Small pieces of the Início: its shortcuts and a section heading. */

export function SectionHeading({ title, id }: { title: string; id?: string }): ReactElement {
  return (
    <div className={styles.sectionHeading}>
      <h2 className={styles.sectionTitle} id={id}>
        {title}
      </h2>
    </div>
  );
}

/** Shortcuts as tiles that share the height of the page's right column. */
export function Shortcuts({ role }: { role: StaffRole }): ReactElement | null {
  const shortcuts = shortcutsFor(role);
  if (shortcuts.length === 0) return null;
  return (
    <nav aria-label={copyPt.inicioShortcuts}>
      <ul className={cn(styles.tiles, motion.stagger)}>
        {shortcuts.map((shortcut) => {
          const Icon = shortcut.icon;
          return (
            <li key={shortcut.href}>
              <Link className={styles.tile} href={shortcut.href} title={shortcut.hint}>
                <Icon aria-hidden="true" className={styles.shortcutIcon} />
                <span className={styles.shortcutText}>
                  <span className={styles.shortcutLabel}>{shortcut.label}</span>
                </span>
                <ArrowUpRight aria-hidden="true" className={styles.shortcutArrow} />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
