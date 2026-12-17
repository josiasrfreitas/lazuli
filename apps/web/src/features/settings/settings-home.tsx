"use client";
import copyPt from "../../i18n/pt";
import { useState, type MouseEvent, type ReactElement } from "react";
import { MapPin, Palette, PenLine, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { parseAsString, useQueryStates } from "nuqs";

import { PageFrame } from "~/components/page-frame/page-frame";
import { AttendanceSettingsPage } from "~/features/student-attendance/settings";

import { AppearanceSection } from "./appearance-section";
import { LapisSection } from "./lapis-section";
import {
  openSettingsSection,
  SETTINGS_SECTION_LABELS,
  settingsGroupsFor,
  settingsHref,
  type SettingsSection,
} from "./sections";
import { SettingsPage } from "./settings-panel";
import styles from "./settings-home.module.css";

const ICONS: Record<SettingsSection, LucideIcon> = {
  aparencia: Palette,
  localizacao: MapPin,
  financeiro: Wallet,
  lapis: PenLine,
};

const CONTENT: Record<SettingsSection, () => ReactElement> = {
  aparencia: AppearanceSection,
  localizacao: AttendanceSettingsPage,
  financeiro: SettingsPage,
  lapis: LapisSection,
};

function plainClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

function SectionMenu({
  sections,
  open,
  onOpen,
}: {
  sections: readonly SettingsSection[];
  open: SettingsSection;
  onOpen: (section: SettingsSection) => void;
}): ReactElement {
  return (
    <nav
      aria-label={copyPt.adjustmentSections}
      className={styles.menu}
      data-single={sections.length === 1}
    >
      {settingsGroupsFor(sections).map((group) => (
        <div className={styles.group} key={group.label}>
          <p className={styles.groupLabel}>{group.label}</p>
          {group.sections.map((section) => {
            const Icon = ICONS[section];
            return (
              <Link
                aria-current={section === open ? "page" : undefined}
                className={styles.link}
                href={settingsHref(section)}
                key={section}
                onClick={(event) => {
                  if (!plainClick(event)) return;
                  event.preventDefault();
                  onOpen(section);
                }}
                prefetch={false}
              >
                <Icon aria-hidden="true" />
                {SETTINGS_SECTION_LABELS[section]}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

/**
 * Ajustes: a menu of groups and one open section, addressed by `?secao=`. A section stays mounted
 * after it was opened, only hidden, so switching never drops what was typed and not saved.
 * `sections` comes from the server, which reads the acting profile.
 */
export function SettingsHome({ sections }: { sections: readonly SettingsSection[] }): ReactElement {
  const [address, setAddress] = useQueryStates(
    { secao: parseAsString, parte: parseAsString },
    { history: "push" },
  );
  const open = openSettingsSection(address.secao, sections);
  const [visited, setVisited] = useState<readonly SettingsSection[]>([open]);
  if (!visited.includes(open)) setVisited([...visited, open]);
  return (
    <PageFrame title={copyPt.settings} scroll="contained">
      <div className={styles.layout}>
        <SectionMenu
          onOpen={(section) => {
            if (section !== open) void setAddress({ secao: section, parte: null });
          }}
          open={open}
          sections={sections}
        />
        <div className={styles.content}>
          {sections
            .filter((section) => visited.includes(section))
            .map((section) => {
              const Content = CONTENT[section];
              return (
                <section
                  aria-label={SETTINGS_SECTION_LABELS[section]}
                  className={styles.section}
                  hidden={section !== open}
                  key={section}
                >
                  <Content />
                </section>
              );
            })}
        </div>
      </div>
    </PageFrame>
  );
}
