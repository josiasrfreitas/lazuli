import type { StaffRole } from "@lazuli/auth/roles";

import {
  ADMINISTRATIVE,
  ADMINISTRATIVE_AND_TEACHER,
  canAccess,
  rolesFor,
  SYSTEM_ADMIN_ONLY,
  type Access,
} from "~/lib/access";
import { experienceActivationHref } from "~/lib/staff-experience";

import copyPt from "../../i18n/pt";

/** The value of `?secao=`; `localizacao` and `financeiro` are older than this page. */
export const SETTINGS_SECTIONS = ["aparencia", "localizacao", "financeiro", "lapis"] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

/** Open to every profile, so it is also where an unknown or closed section falls back to. */
export const DEFAULT_SETTINGS_SECTION = "aparencia" satisfies SettingsSection;

/**
 * Who sees each section. It decides what the page renders; the data behind each one stays guarded
 * by its own procedures.
 */
const SECTION_ACCESS: Record<SettingsSection, Access> = {
  aparencia: ADMINISTRATIVE_AND_TEACHER,
  localizacao: ADMINISTRATIVE,
  financeiro: SYSTEM_ADMIN_ONLY,
  lapis: SYSTEM_ADMIN_ONLY,
};

export const SETTINGS_SECTION_LABELS: Record<SettingsSection, string> = {
  aparencia: copyPt.settingsAppearance,
  localizacao: copyPt.location,
  financeiro: copyPt.finance,
  lapis: copyPt.assistantName,
};

const GROUPS: readonly { label: string; sections: readonly SettingsSection[] }[] = [
  { label: copyPt.lapisOwnTitle, sections: ["aparencia"] },
  { label: copyPt.school, sections: ["localizacao", "financeiro"] },
  { label: copyPt.settingsGroupAssistant, sections: ["lapis"] },
];

export function settingsSectionsFor(role: StaffRole): SettingsSection[] {
  return SETTINGS_SECTIONS.filter((section) => canAccess(role, SECTION_ACCESS[section]));
}

export type SettingsGroup = { label: string; sections: SettingsSection[] };

/** The side menu: a group with nothing this profile may open is left out. */
export function settingsGroupsFor(allowed: readonly SettingsSection[]): SettingsGroup[] {
  return GROUPS.flatMap(({ label, sections }) => {
    const visible = sections.filter((section) => allowed.includes(section));
    return visible.length === 0 ? [] : [{ label, sections: visible }];
  });
}

function knownSection(value: string | null | undefined): SettingsSection | undefined {
  return SETTINGS_SECTIONS.find((section) => section === value);
}

/** The section an address opens for someone allowed to see `allowed`. */
export function openSettingsSection(
  value: string | null | undefined,
  allowed: readonly SettingsSection[],
): SettingsSection {
  const section = knownSection(value);
  return section && allowed.includes(section) ? section : DEFAULT_SETTINGS_SECTION;
}

/**
 * The other profile this person holds that opens the section they asked for. Ajustes used to be
 * closed to teachers, so a link to a school section switched whoever also has an administrative
 * profile; it still does, now per section.
 */
export function settingsRoleSwitch(
  value: string | null | undefined,
  identity: { role: StaffRole; roles?: readonly StaffRole[] },
): StaffRole | null {
  const section = knownSection(value);
  if (!section || canAccess(identity.role, SECTION_ACCESS[section])) return null;
  return (
    rolesFor(SECTION_ACCESS[section]).find((role) => identity.roles?.includes(role) ?? false) ??
    null
  );
}

export function settingsHref(section: SettingsSection): string {
  return `/ajustes?secao=${section}`;
}

type AddressValue = string | string[] | undefined;
const first = (value: AddressValue): string | undefined =>
  Array.isArray(value) ? value[0] : value;

/** Where to send someone whose other profile opens what they asked for, at the same part of it. */
export function settingsSwitchHref(
  asked: { secao?: AddressValue; parte?: AddressValue },
  identity: Parameters<typeof settingsRoleSwitch>[1],
): string | null {
  const section = knownSection(first(asked.secao));
  const role = settingsRoleSwitch(section, identity);
  if (!section || !role) return null;
  const part = first(asked.parte);
  const address = settingsHref(section) + (part ? `&${new URLSearchParams({ parte: part })}` : "");
  return experienceActivationHref(role, address);
}
